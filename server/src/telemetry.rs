//! Best-effort activity reports for an operator-configured companion endpoint.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use bytes::Bytes;
use chrono::{DateTime, Utc};
use http::{HeaderValue, Request, header};
use http_body_util::Full;
use hyper_rustls::HttpsConnector;
use hyper_util::client::legacy::{Client, connect::HttpConnector};
use hyper_util::rt::TokioExecutor;
use rustls_platform_verifier::BuilderVerifierExt;
use serde::Serialize;
use tokio::sync::watch;
use zeroize::Zeroizing;

use crate::auth::AuthStore;
use crate::config::TelemetryConfig;

const IDLE_CAP_SECS: u64 = 900;
const IDLE_CAP: Duration = Duration::from_secs(IDLE_CAP_SECS);
const REPORT_PERIOD: Duration = Duration::from_secs(900);
const FLUSH_TIMEOUT: Duration = Duration::from_secs(3);

pub struct UsageTelemetry {
    config: TelemetryConfig,
    client: Client<HttpsConnector<HttpConnector>, Full<Bytes>>,
    activity: Mutex<Activity>,
}

#[derive(Serialize)]
struct UsageReport<'a> {
    service_id: &'a str,
    reporter_id: &'a str,
    window_start: DateTime<Utc>,
    window_end: DateTime<Utc>,
    records: Vec<UsageRecord>,
}

#[derive(Serialize)]
struct UsageRecord {
    actor_id: String,
    session_count: u64,
    client_active_seconds: u64,
    host_online_seconds: u64,
    last_used_at: DateTime<Utc>,
}

struct ActorActivity {
    last_seen: Instant,
    session_count: u64,
    active: Duration,
    dirty: bool,
}

struct Activity {
    started: Instant,
    started_at: DateTime<Utc>,
    window_start: DateTime<Utc>,
    actor_cache: HashMap<String, (Instant, Option<String>)>,
    actors: HashMap<String, ActorActivity>,
}

impl Activity {
    fn new(started: Instant, started_at: DateTime<Utc>) -> Self {
        Self {
            started,
            started_at,
            window_start: started_at,
            actor_cache: HashMap::new(),
            actors: HashMap::new(),
        }
    }

    fn record(&mut self, actor_id: String, now: Instant) {
        use std::collections::hash_map::Entry;

        match self.actors.entry(actor_id) {
            Entry::Vacant(entry) => {
                entry.insert(ActorActivity {
                    last_seen: now,
                    session_count: 1,
                    active: Duration::ZERO,
                    dirty: true,
                });
            }
            Entry::Occupied(mut entry) => {
                let actor = entry.get_mut();
                let delta = now.duration_since(actor.last_seen);
                if delta.is_zero() {
                    return;
                }
                if delta > IDLE_CAP {
                    actor.session_count += 1;
                } else {
                    actor.active += delta;
                }
                actor.last_seen = now;
                actor.dirty = true;
            }
        }
    }

    fn take_window(&mut self, now: Instant) -> (DateTime<Utc>, DateTime<Utc>, Vec<UsageRecord>) {
        let window_end = self.started_at + now.duration_since(self.started);
        if window_end <= self.window_start {
            return (self.window_start, window_end, Vec::new());
        }
        let window_start = std::mem::replace(&mut self.window_start, window_end);
        let mut records = Vec::new();
        self.actors.retain(|actor_id, actor| {
            if actor.dirty {
                let client_active_seconds = actor.active.as_secs();
                records.push(UsageRecord {
                    actor_id: actor_id.clone(),
                    session_count: std::mem::take(&mut actor.session_count),
                    client_active_seconds,
                    host_online_seconds: 0,
                    last_used_at: self.started_at + actor.last_seen.duration_since(self.started),
                });
                actor.active -= Duration::from_secs(client_active_seconds);
                actor.dirty = false;
            }
            now.duration_since(actor.last_seen) <= IDLE_CAP
        });
        self.actor_cache
            .retain(|_, (cached_at, _)| now.duration_since(*cached_at) < REPORT_PERIOD);
        (window_start, window_end, records)
    }
}

impl UsageTelemetry {
    pub fn new(config: TelemetryConfig) -> Result<Self, &'static str> {
        let tls_config = rustls::ClientConfig::builder_with_provider(Arc::new(
            rustls::crypto::ring::default_provider(),
        ))
        .with_safe_default_protocol_versions()
        .map_err(|_| "TLS protocol initialization failed")?
        .with_platform_verifier()
        .map_err(|_| "TLS certificate verifier initialization failed")?
        .with_no_client_auth();
        // The destination is fixed by the operator and never routed through a tenant.
        let connector = hyper_rustls::HttpsConnectorBuilder::new()
            .with_tls_config(tls_config)
            .https_or_http()
            .enable_http1()
            .build();
        let client = Client::builder(TokioExecutor::new()).build(connector);
        Ok(Self {
            config,
            client,
            activity: Mutex::new(Activity::new(Instant::now(), Utc::now())),
        })
    }

    pub fn record_activity(&self, auth: &AuthStore, user_id: &str) {
        let Ok(mut activity) = self.activity.lock() else {
            return;
        };
        let now = Instant::now();
        if let Some((cached_at, actor_id)) = activity.actor_cache.get(user_id)
            && now.duration_since(*cached_at) < REPORT_PERIOD
        {
            if let Some(actor_id) = actor_id.clone() {
                activity.record(actor_id, now);
            }
            return;
        }
        drop(activity);

        let actor_id = auth.oidc_actor_id_for_user(user_id);
        if let Ok(mut activity) = self.activity.lock() {
            let now = Instant::now();
            activity
                .actor_cache
                .insert(user_id.to_owned(), (now, actor_id.clone()));
            if let Some(actor_id) = actor_id {
                activity.record(actor_id, now);
            }
        }
    }

    pub async fn run(&self, mut shutdown: watch::Receiver<bool>) {
        // interval_at avoids a flush at startup. Delay avoids catch-up bursts.
        let mut ticker =
            tokio::time::interval_at(tokio::time::Instant::now() + REPORT_PERIOD, REPORT_PERIOD);
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            tokio::select! {
                biased;
                _ = shutdown.changed() => return,
                _ = ticker.tick() => self.flush_now().await,
            }
        }
    }

    pub async fn flush_now(&self) {
        let (window_start, window_end, records) = match self.activity.lock() {
            Ok(mut activity) => activity.take_window(Instant::now()),
            Err(_) => return,
        };
        if records.is_empty() {
            return;
        }

        let report = UsageReport {
            service_id: &self.config.service_id,
            reporter_id: &self.config.reporter_id,
            window_start,
            window_end,
            records,
        };
        let warning = match tokio::time::timeout(FLUSH_TIMEOUT, self.send(report)).await {
            Ok(Ok(())) => return,
            Ok(Err(warning)) => warning,
            Err(_) => "request timed out".to_owned(),
        };
        eprintln!("[mailx-server] usage telemetry flush warning: {warning}");
    }

    async fn send(&self, report: UsageReport<'_>) -> Result<(), String> {
        let json = serde_json::to_vec(&report).map_err(|_| "cannot encode report JSON")?;
        let bearer = Zeroizing::new(format!("Bearer {}", self.config.token.as_str()));
        let mut authorization =
            HeaderValue::from_str(&bearer).map_err(|_| "invalid bearer token header")?;
        authorization.set_sensitive(true);
        let request = Request::post(self.config.url.clone())
            .header(header::AUTHORIZATION, authorization)
            .header(header::CONTENT_TYPE, "application/json")
            .header(header::ACCEPT, "application/json")
            .body(Full::new(Bytes::from(json)))
            .map_err(|_| "cannot build report request")?;
        let response = self
            .client
            .request(request)
            .await
            .map_err(|_| "HTTP transport failed")?;
        if !response.status().is_success() {
            return Err(format!("upstream HTTP {}", response.status().as_u16()));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests;
