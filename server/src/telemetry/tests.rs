use super::*;
use axum::body::Body;
use axum::extract::{Json, State};
use axum::http::{HeaderMap, StatusCode};
use axum::{Router, routing::post};
use serde_json::{Value, json};
use tokio::net::TcpListener;
use tokio::sync::mpsc;
use tower::ServiceExt;

use crate::auth::SESSION_COOKIE_NAME;
use crate::config::{AuthMode, ServerConfig};
use crate::state::AppState;

#[test]
fn activity_caps_idle_gaps_and_spans_reporting_windows() {
    let now = Instant::now();
    let wall = Utc::now();
    let mut activity = Activity::new(now, wall);
    let record_at = |activity: &mut Activity, secs| {
        activity.record("42".to_owned(), now + Duration::from_secs(secs));
    };
    record_at(&mut activity, 0);
    record_at(&mut activity, 0);
    record_at(&mut activity, 900);
    let (start, end, records) = activity.take_window(now + Duration::from_secs(900));
    assert_eq!(start, wall);
    assert_eq!(end, wall + Duration::from_secs(900));
    assert_eq!(records.len(), 1);
    assert_eq!(records[0].session_count, 1);
    assert_eq!(records[0].client_active_seconds, IDLE_CAP_SECS);
    assert_eq!(records[0].last_used_at, end);

    record_at(&mut activity, 920);
    record_at(&mut activity, 1821);
    let (start, _, records) = activity.take_window(now + Duration::from_secs(1850));
    assert_eq!(start, end);
    assert_eq!(records[0].session_count, 1);
    assert_eq!(records[0].client_active_seconds, 20);
    assert_eq!(records[0].last_used_at, wall + Duration::from_secs(1821));

    let (_, _, idle) = activity.take_window(now + Duration::from_secs(2750));
    assert!(idle.is_empty());
    assert!(activity.actors.is_empty());
}

#[test]
fn subjects_are_resolved_without_using_local_id_or_email() {
    let dir = tempfile::tempdir().unwrap();
    let auth = AuthStore::open(dir.path(), AuthMode::Oidc, true).unwrap();
    for (subject, expected) in [
        ("https://idp.example| 42 ", Some("42")),
        ("plain-sub", Some("plain-sub")),
        ("https://idp.example|", None),
    ] {
        let user = auth
            .resolve_or_provision_oidc_user(subject, "", "Test", "user", false)
            .unwrap();
        assert_eq!(auth.oidc_actor_id_for_user(&user).as_deref(), expected);
    }
}

fn app_state(data_dir: &std::path::Path, target: &str) -> Arc<AppState> {
    AppState::new(
        ServerConfig::from_lookup(|key| match key {
            "MAILX_DATA_DIR" => Some(data_dir.display().to_string()),
            "MAILX_MASTER_KEY" => Some("ab".repeat(32)),
            "MAILX_REMOTE_MCP_ENABLED" => Some("true".to_owned()),
            "MAILX_MCP_OAUTH_MODE" => Some("builtin".to_owned()),
            "MAILX_TELEMETRY_URL" => Some(target.to_owned()),
            "MAILX_TELEMETRY_TOKEN" => Some("mock-token".to_owned()),
            "MAILX_TELEMETRY_REPORTER_ID" => Some("test-node".to_owned()),
            _ => None,
        })
        .unwrap(),
    )
    .unwrap()
}

async fn get_session(app: &Router, cookie: &str) -> axum::response::Response {
    app.clone()
        .oneshot(
            Request::get("/api/v1/auth/session")
                .header(header::COOKIE, format!("{SESSION_COOKIE_NAME}={cookie}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap()
}

#[tokio::test]
async fn authenticated_web_and_mcp_report_oidc_activity_to_loopback() {
    let (tx, mut rx) = mpsc::unbounded_channel();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let target = format!(
        "http://{}/api/v2/companion/usage-reports",
        listener.local_addr().unwrap()
    );
    let mock = Router::new()
        .route(
            "/api/v2/companion/usage-reports",
            post(
                |State(tx): State<mpsc::UnboundedSender<(HeaderMap, Value)>>,
                 headers: HeaderMap,
                 Json(report): Json<Value>| async move {
                    tx.send((headers, report)).unwrap();
                    StatusCode::ACCEPTED
                },
            ),
        )
        .with_state(tx);
    let mock_task = tokio::spawn(async move { axum::serve(listener, mock).await });

    let dir = tempfile::tempdir().unwrap();
    let state = app_state(dir.path(), &target);
    let app = crate::api::router(Arc::clone(&state));
    let local_setup = std::fs::read_to_string(state.setup_token_path()).unwrap();
    let (local, ..) = state
        .run_auth(move |auth| {
            auth.setup_local_admin(
                &local_setup,
                "local@example.test",
                "Test",
                "test-only password",
                "MailX",
            )
        })
        .await
        .unwrap();
    let local_uid = local.user.id.clone();
    assert!(
        state
            .run_auth(move |auth| Ok(auth.oidc_actor_id_for_user(&local_uid)))
            .await
            .unwrap()
            .is_none()
    );
    assert_eq!(
        get_session(&app, &local.cookie_value).await.status(),
        StatusCode::OK
    );
    assert_eq!(
        get_session(&app, "invalid-cookie").await.status(),
        StatusCode::OK
    );

    let web_user = state
        .run_auth(|auth| {
            auth.login_or_provision_oidc("https://idp.example|42", "", "Test", "user", None)
        })
        .await
        .unwrap();
    assert_eq!(
        get_session(&app, &web_user.cookie_value).await.status(),
        StatusCode::OK
    );

    let mcp_user = state
        .run_auth(|auth| auth.resolve_or_provision_oidc_user("43", "", "Test", "user", false))
        .await
        .unwrap();
    let runtime = state.tenants.get_or_open(&mcp_user).await.unwrap();
    runtime.settings.set_mcp_enabled(true).unwrap();
    let token_uid = mcp_user.clone();
    let token = state
        .run_auth(move |auth| auth.create_mcp_token(&token_uid, "test-client", None))
        .await
        .unwrap();
    let response = app
        .oneshot(
            Request::post("/mcp")
                .header(header::AUTHORIZATION, format!("Bearer {}", token.token))
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::ACCEPT, "application/json, text/event-stream")
                .body(Body::from(
                    json!({
                        "jsonrpc": "2.0", "id": 1, "method": "initialize",
                        "params": {"protocolVersion": "2025-03-26", "capabilities": {},
                                   "clientInfo": {"name": "test", "version": "1"}}
                    })
                    .to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert!(response.headers().contains_key("mcp-session-id"));

    let reporter = state.telemetry.as_ref().unwrap();
    reporter.flush_now().await;
    let (headers, report) = rx.try_recv().unwrap();
    assert_eq!(headers[header::AUTHORIZATION], "Bearer mock-token");
    assert_eq!(headers[header::CONTENT_TYPE], "application/json");
    assert_eq!(headers[header::ACCEPT], "application/json");
    assert_eq!(report["service_id"], "mailx_web");
    assert_eq!(report["reporter_id"], "test-node");
    let parse_time = |value: &Value| DateTime::parse_from_rfc3339(value.as_str().unwrap()).unwrap();
    let start = parse_time(&report["window_start"]);
    let end = parse_time(&report["window_end"]);
    assert!(start < end);
    let mut records = report["records"].as_array().unwrap().clone();
    records.sort_by_key(|record| record["actor_id"].as_str().unwrap().to_owned());
    assert_eq!(records.len(), 2);
    for (record, actor_id) in records.iter().zip(["42", "43"]) {
        let last_used = parse_time(&record["last_used_at"]);
        assert!(start <= last_used && last_used <= end);
        assert_eq!(
            record,
            &json!({
                "actor_id": actor_id,
                "session_count": 1,
                "client_active_seconds": 0,
                "host_online_seconds": 0,
                "last_used_at": record["last_used_at"]
            })
        );
    }
    reporter.flush_now().await;
    assert!(rx.try_recv().is_err());
    state.tenants.shutdown_all().await;
    mock_task.abort();
}

#[tokio::test]
async fn flush_failures_leave_authenticated_web_requests_operational() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/report", listener.local_addr().unwrap());
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    let mock_task = tokio::spawn(async move {
        let (mut stream, _) = listener.accept().await.unwrap();
        let mut buf = [0; 4096];
        assert!(stream.read(&mut buf).await.unwrap() > 0);
        stream
            .write_all(b"HTTP/1.1 500 Internal Server Error\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
            .await
            .unwrap();
        drop(stream);

        let (mut stream, _) = listener.accept().await.unwrap();
        assert!(stream.read(&mut buf).await.unwrap() > 0);
        // Disconnect before writing an HTTP response.
    });
    let dir = tempfile::tempdir().unwrap();
    let state = app_state(dir.path(), &url);
    let app = crate::api::router(Arc::clone(&state));
    let user = state
        .run_auth(|auth| auth.login_or_provision_oidc("42", "", "Test", "user", None))
        .await
        .unwrap();
    let reporter = state.telemetry.as_ref().unwrap();

    assert_eq!(
        get_session(&app, &user.cookie_value).await.status(),
        StatusCode::OK
    );
    reporter.flush_now().await;

    assert_eq!(
        get_session(&app, &user.cookie_value).await.status(),
        StatusCode::OK
    );
    reporter.flush_now().await;
    tokio::time::timeout(Duration::from_secs(1), mock_task)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(
        get_session(&app, &user.cookie_value).await.status(),
        StatusCode::OK
    );
}
