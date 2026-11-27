//! Settings › Feedback's commands (docs/DESIGN_IN_APP_FEEDBACK.md §6). The
//! page builds the multipart body and hands it over as raw bytes; the
//! webview never reaches the network. This adds the client line and, when
//! Send as names an account, that storage's sign-in, sends the ticket to the
//! feedback service, and keeps its receipt in `~/.mallard/feedback.json`.
use bytes::Bytes;
use mallard_domain::StorageConfig;
use mallard_infrastructure::feedback::{
    record_feedback_receipt, ticket_reference, FeedbackReceipt,
};
use mallard_infrastructure::managed_cloud::{self, client::ManagedCloudClient, ErrorKind};
use mallard_infrastructure::persistence::LocalStateRepository;
use mallard_infrastructure::storage_providers::managed_cloud::{client_for, provider_key};
use serde::Serialize;
use std::env::consts::{ARCH, OS};
use tauri::ipc::{InvokeBody, Request};

/// Three 10 MiB images, the message, and the multipart framing.
const MAX_FEEDBACK_BODY_BYTES: usize = 31 * 1024 * 1024;
const MAX_CONTENT_TYPE_BYTES: usize = 256;
/// Names the storage whose sign-in travels with the ticket.
const ACCOUNT_HEADER: &str = "mallard-feedback-account";

/// What a ticket carries about this machine, and the account Send as
/// offers. The page shows it as is: nothing else about the machine leaves.
#[derive(Debug, Serialize)]
pub struct FeedbackContext {
    app_version: String,
    os: &'static str,
    arch: &'static str,
    account: Option<FeedbackAccount>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct FeedbackAccount {
    storage_id: String,
    login: String,
}

#[derive(Debug, Serialize)]
pub struct FeedbackSent {
    ticket_id: String,
    reference: String,
    sent_at: i64,
}

/// Why nothing was sent, in the codes the page words.
#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct FeedbackFailure {
    code: &'static str,
}

impl FeedbackFailure {
    fn of(code: &'static str) -> Self {
        Self { code }
    }
}

fn repository() -> Result<LocalStateRepository, FeedbackFailure> {
    LocalStateRepository::from_user_home().map_err(|_| FeedbackFailure::of("feedback_failed"))
}

/// `Mallard/<version> (<os>; <arch>)`: the version, the OS family, and the
/// processor, which is all the diagnostics a ticket has.
fn client_line(version: &str) -> String {
    format!("Mallard/{version} ({OS}; {ARCH})")
}

/// The Mallard Cloud storages whose sign-in may travel with feedback: those
/// on the service feedback goes to, by name. A token never leaves for
/// another host.
fn feedback_accounts<'a>(storages: &'a [StorageConfig], origin: &str) -> Vec<&'a StorageConfig> {
    let mut accounts: Vec<&StorageConfig> = storages
        .iter()
        .filter(|storage| {
            storage.provider == provider_key()
                && storage.provider_config.settings.get_str("service_origin") == Some(origin)
        })
        .collect();
    accounts.sort_by(|left, right| left.name.cmp(&right.name));
    accounts
}

fn offered_account(storages: &[StorageConfig], origin: &str) -> Option<FeedbackAccount> {
    feedback_accounts(storages, origin)
        .into_iter()
        .find_map(|storage| {
            let login = storage.provider_config.settings.get_str("account_login")?;
            Some(FeedbackAccount {
                storage_id: storage.id.as_str().to_owned(),
                login: login.to_owned(),
            })
        })
}

/// What the page sent: the raw multipart body and its content type, refused
/// before anything leaves when it is not a multipart form within the bound,
/// and the storage Send as named, if any.
struct PageRequest {
    body: Bytes,
    content_type: String,
    account: Option<String>,
}

fn page_request(request: &Request<'_>) -> Result<PageRequest, FeedbackFailure> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err(FeedbackFailure::of("feedback_failed"));
    };
    if body.len() > MAX_FEEDBACK_BODY_BYTES {
        return Err(FeedbackFailure::of("feedback_too_large"));
    }
    let content_type = request
        .headers()
        .get("content-type")
        .and_then(|value| value.to_str().ok())
        .filter(|value| {
            value.starts_with("multipart/form-data; boundary=")
                && value.len() <= MAX_CONTENT_TYPE_BYTES
        })
        .ok_or_else(|| FeedbackFailure::of("feedback_failed"))?;
    let account = request
        .headers()
        .get(ACCOUNT_HEADER)
        .and_then(|value| value.to_str().ok())
        .map(str::to_owned);
    Ok(PageRequest {
        body: Bytes::copy_from_slice(body),
        content_type: content_type.to_owned(),
        account,
    })
}

/// The service's answer in the page's words. Only a ticket sent with an
/// account can meet a refused sign-in.
fn failure_code(kind: ErrorKind) -> &'static str {
    match kind {
        ErrorKind::RateLimit => "feedback_limit_reached",
        ErrorKind::Auth | ErrorKind::Permission => "feedback_sign_in_expired",
        ErrorKind::Invalid | ErrorKind::Integrity => "feedback_refused",
        ErrorKind::TooLarge => "feedback_too_large",
        ErrorKind::Unreachable | ErrorKind::Unknown | ErrorKind::Unavailable => {
            "feedback_unreachable"
        }
        _ => "feedback_failed",
    }
}

#[tauri::command]
pub async fn get_feedback_context(
    app: tauri::AppHandle,
) -> Result<FeedbackContext, FeedbackFailure> {
    let config = repository()?
        .load_config()
        .map_err(|_| FeedbackFailure::of("feedback_failed"))?;
    Ok(FeedbackContext {
        app_version: app.package_info().version.to_string(),
        os: OS,
        arch: ARCH,
        account: offered_account(&config.storages, &managed_cloud::default_origin()),
    })
}

#[tauri::command]
pub async fn send_feedback(
    app: tauri::AppHandle,
    request: Request<'_>,
) -> Result<FeedbackSent, FeedbackFailure> {
    let PageRequest {
        body,
        content_type,
        account,
    } = page_request(&request)?;
    let origin = managed_cloud::default_origin();
    let repository = repository()?;
    let client = match account {
        None => ManagedCloudClient::new(&origin, None)
            .map_err(|_| FeedbackFailure::of("feedback_failed"))?,
        Some(storage_id) => {
            let config = repository
                .load_config()
                .map_err(|_| FeedbackFailure::of("feedback_failed"))?;
            let storage = feedback_accounts(&config.storages, &origin)
                .into_iter()
                .find(|storage| storage.id.as_str() == storage_id)
                .ok_or_else(|| FeedbackFailure::of("feedback_account_unavailable"))?;
            client_for(&storage.provider_config)
                .map_err(|_| FeedbackFailure::of("feedback_account_unavailable"))?
                .1
        }
    };
    let created = client
        .submit_feedback(
            body,
            &content_type,
            &client_line(&app.package_info().version.to_string()),
        )
        .await
        .map_err(|error| FeedbackFailure::of(failure_code(error.kind)))?;
    let sent = FeedbackSent {
        reference: ticket_reference(&created.ticket_id),
        ticket_id: created.ticket_id.clone(),
        sent_at: created.created_at,
    };
    // The ticket exists whether or not its receipt lands. A failed write
    // costs only the replies a later layer would show; reporting a failure
    // here would have the user send the ticket again.
    let _ = record_feedback_receipt(
        &repository,
        FeedbackReceipt {
            service_origin: origin,
            ticket_id: created.ticket_id,
            reply_key: created.reply_key,
            sent_at: created.created_at,
        },
    );
    Ok(sent)
}

#[cfg(test)]
mod tests {
    use super::*;
    use mallard_domain::{
        BoundedConfigObject, SecretMap, SecretValue, StorageId, StorageProviderConfig,
    };
    use mallard_infrastructure::feedback::load_feedback_receipts;
    use mallard_infrastructure::managed_cloud::stub::StubManagedCloud;
    use mallard_infrastructure::storage_providers::managed_cloud::{
        token_key, ManagedCloudSettingsV1,
    };

    fn cloud_storage(id: &str, name: &str, origin: &str, login: &str) -> StorageConfig {
        let mut secrets = SecretMap::empty();
        secrets
            .insert(
                token_key(),
                SecretValue::parse("token-canary-0123456789abcdef").unwrap(),
            )
            .unwrap();
        StorageConfig {
            id: StorageId::parse(id).unwrap(),
            name: name.into(),
            provider: provider_key(),
            provider_config: StorageProviderConfig::new(
                1,
                BoundedConfigObject::encode(&ManagedCloudSettingsV1 {
                    service_origin: origin.into(),
                    github_user_id: "123".into(),
                    account_login: login.into(),
                })
                .unwrap(),
                secrets,
            ),
        }
    }

    /// A browser-shaped multipart body: the fields, then each image as
    /// `image-N.png`.
    fn multipart(fields: &[(&str, &str)], images: &[&[u8]]) -> (String, Vec<u8>) {
        let boundary = "----MallardFeedbackTestBoundary";
        let mut body = Vec::new();
        for (name, value) in fields {
            body.extend_from_slice(
                format!("--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{value}\r\n").as_bytes(),
            );
        }
        for (index, image) in images.iter().enumerate() {
            body.extend_from_slice(
                format!(
                    "--{boundary}\r\nContent-Disposition: form-data; name=\"image\"; filename=\"image-{}.png\"\r\nContent-Type: image/png\r\n\r\n",
                    index + 1
                )
                .as_bytes(),
            );
            body.extend_from_slice(image);
            body.extend_from_slice(b"\r\n");
        }
        body.extend_from_slice(format!("--{boundary}--\r\n").as_bytes());
        (format!("multipart/form-data; boundary={boundary}"), body)
    }

    async fn send(
        client: &ManagedCloudClient,
        fields: &[(&str, &str)],
        images: &[&[u8]],
    ) -> Result<mallard_infrastructure::managed_cloud::client::FeedbackCreated, &'static str> {
        let (content_type, body) = multipart(fields, images);
        client
            .submit_feedback(Bytes::from(body), &content_type, &client_line("1.0.10"))
            .await
            .map_err(|error| failure_code(error.kind))
    }

    #[derive(Debug, Serialize, serde::Deserialize, PartialEq, Eq)]
    struct Probe {
        bytes: usize,
        content_type: String,
        account: Option<String>,
    }

    /// Reads a request the way `send_feedback` does, and says what it found.
    #[tauri::command]
    fn probe_page_request(request: Request<'_>) -> Result<Probe, FeedbackFailure> {
        let page = page_request(&request)?;
        Ok(Probe {
            bytes: page.body.len(),
            content_type: page.content_type,
            account: page.account,
        })
    }

    #[test]
    fn the_page_body_and_its_headers_reach_the_command_through_the_ipc() {
        let app = tauri::test::mock_builder()
            .invoke_handler(tauri::generate_handler![probe_page_request])
            .build(tauri::test::mock_context(tauri::test::noop_assets()))
            .unwrap();
        let webview = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
            .build()
            .unwrap();
        // As `projectSyncApi.sendFeedback` invokes: raw bytes, the boundary in
        // Content-Type, and the account header when Send as is on.
        let invoke = |body: InvokeBody, headers: &[(&str, &str)]| {
            let mut map = tauri::http::HeaderMap::new();
            for (name, value) in headers {
                map.insert(
                    tauri::http::HeaderName::from_bytes(name.as_bytes()).unwrap(),
                    tauri::http::HeaderValue::from_str(value).unwrap(),
                );
            }
            tauri::test::get_ipc_response(
                &webview,
                tauri::webview::InvokeRequest {
                    cmd: "probe_page_request".into(),
                    callback: tauri::ipc::CallbackFn(0),
                    error: tauri::ipc::CallbackFn(1),
                    // The app's own origin: Tauri refuses a custom command
                    // from any other unless a capability allows it.
                    url: if cfg!(windows) {
                        "http://tauri.localhost"
                    } else {
                        "tauri://localhost"
                    }
                    .parse()
                    .unwrap(),
                    body,
                    headers: map,
                    invoke_key: tauri::test::INVOKE_KEY.to_string(),
                },
            )
            .map(|response| response.deserialize::<Probe>().unwrap())
        };
        let (content_type, body) = multipart(
            &[
                ("kind", "idea"),
                ("body", "Pin sessions."),
                ("locale", "en"),
            ],
            &[],
        );
        assert_eq!(
            invoke(
                InvokeBody::Raw(body.clone()),
                &[
                    ("Content-Type", &content_type),
                    ("Mallard-Feedback-Account", "storage-a")
                ],
            ),
            Ok(Probe {
                bytes: body.len(),
                content_type: content_type.clone(),
                account: Some("storage-a".into()),
            }),
        );
        assert_eq!(
            invoke(
                InvokeBody::Raw(body.clone()),
                &[("Content-Type", &content_type)]
            )
            .map(|probe| probe.account),
            Ok(None),
        );
        let refused = |code: &str| Err(serde_json::json!({ "code": code }));
        assert_eq!(
            invoke(
                InvokeBody::Json(serde_json::json!({})),
                &[("Content-Type", &content_type)]
            ),
            refused("feedback_failed"),
        );
        assert_eq!(
            invoke(
                InvokeBody::Raw(body),
                &[("Content-Type", "application/json")]
            ),
            refused("feedback_failed"),
        );
        assert_eq!(
            invoke(
                InvokeBody::Raw(vec![0; MAX_FEEDBACK_BODY_BYTES + 1]),
                &[("Content-Type", &content_type)],
            ),
            refused("feedback_too_large"),
        );
    }

    #[test]
    fn the_client_line_names_version_os_and_processor_only() {
        assert_eq!(
            client_line("1.0.10"),
            format!("Mallard/1.0.10 ({OS}; {ARCH})")
        );
        assert!(["macos", "windows", "linux"].contains(&OS));
    }

    #[test]
    fn the_service_answer_becomes_the_page_code() {
        assert_eq!(failure_code(ErrorKind::RateLimit), "feedback_limit_reached");
        assert_eq!(failure_code(ErrorKind::Auth), "feedback_sign_in_expired");
        assert_eq!(failure_code(ErrorKind::Invalid), "feedback_refused");
        assert_eq!(failure_code(ErrorKind::TooLarge), "feedback_too_large");
        assert_eq!(failure_code(ErrorKind::Unknown), "feedback_unreachable");
        assert_eq!(failure_code(ErrorKind::Unavailable), "feedback_unreachable");
        assert_eq!(failure_code(ErrorKind::Limit), "feedback_failed");
    }

    #[test]
    fn only_storages_on_the_feedback_service_are_offered() {
        let storages = vec![
            cloud_storage(
                "storage-b",
                "Mallard Cloud b",
                "https://mallard-ai.com",
                "beta",
            ),
            cloud_storage(
                "storage-a",
                "Mallard Cloud a",
                "https://mallard-ai.com",
                "alpha",
            ),
            cloud_storage(
                "storage-s",
                "Staging",
                "https://staging.mallard-ai.com",
                "stage",
            ),
        ];
        assert_eq!(
            offered_account(&storages, "https://mallard-ai.com"),
            Some(FeedbackAccount {
                storage_id: "storage-a".into(),
                login: "alpha".into()
            }),
        );
        assert_eq!(
            feedback_accounts(&storages, "https://staging.mallard-ai.com").len(),
            1
        );
        assert!(offered_account(&storages, "https://elsewhere.example").is_none());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_ticket_goes_to_the_service_and_its_receipt_stays_here() {
        let stub = StubManagedCloud::start().await;
        let (_, token) = stub.state.lock().unwrap().add_user("octocat");
        let home = tempfile::tempdir().unwrap();
        let repository = LocalStateRepository::from_home_dir(home.path()).unwrap();

        let anonymous = ManagedCloudClient::new(&stub.endpoint, None).unwrap();
        let png: &[u8] = b"\x89PNG\r\n\x1a\nrest";
        let created = send(
            &anonymous,
            &[("kind", "bug"), ("body", "Pull stops."), ("locale", "en")],
            &[png],
        )
        .await
        .unwrap();
        let ticket = stub.state.lock().unwrap().feedback.last().cloned().unwrap();
        assert_eq!(ticket.ticket_id, created.ticket_id);
        assert_eq!(
            (
                ticket.kind.as_str(),
                ticket.body.as_str(),
                ticket.login.as_deref()
            ),
            ("bug", "Pull stops.", None)
        );
        assert_eq!(ticket.client, client_line("1.0.10"));
        assert_eq!(
            ticket.images,
            vec![("image-1.png".to_owned(), "image/png".to_owned(), 12)]
        );

        record_feedback_receipt(
            &repository,
            FeedbackReceipt {
                service_origin: stub.endpoint.clone(),
                ticket_id: created.ticket_id.clone(),
                reply_key: created.reply_key,
                sent_at: created.created_at,
            },
        )
        .unwrap();
        let receipts = load_feedback_receipts(&repository).unwrap().receipts;
        assert_eq!(receipts[0].ticket_id, created.ticket_id);
        assert_eq!(receipts[0].reply_key.expose(), ticket.reply_key);

        // Send as: the session names the account on the ticket.
        let signed_in =
            ManagedCloudClient::new(&stub.endpoint, Some(SecretValue::parse(token).unwrap()))
                .unwrap();
        send(
            &signed_in,
            &[
                ("kind", "idea"),
                ("body", "Pin sessions."),
                ("locale", "zh-CN"),
            ],
            &[],
        )
        .await
        .unwrap();
        assert_eq!(
            stub.state
                .lock()
                .unwrap()
                .feedback
                .last()
                .unwrap()
                .login
                .as_deref(),
            Some("octocat")
        );
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn the_service_refusals_reach_the_page_as_codes() {
        let stub = StubManagedCloud::start().await;
        let anonymous = ManagedCloudClient::new(&stub.endpoint, None).unwrap();
        let svg: &[u8] = b"<svg xmlns='http://www.w3.org/2000/svg'/>";
        let idea = [("kind", "idea"), ("body", "one"), ("locale", "en")];
        assert_eq!(
            send(&anonymous, &idea, &[svg]).await.err(),
            Some("feedback_refused")
        );
        assert_eq!(
            send(
                &anonymous,
                &[("kind", "idea"), ("body", "   "), ("locale", "en")],
                &[]
            )
            .await
            .err(),
            Some("feedback_refused"),
        );
        assert_eq!(
            send(
                &anonymous,
                &[("kind", "question"), ("body", "x"), ("locale", "en")],
                &[]
            )
            .await
            .err(),
            Some("feedback_refused"),
        );
        let stale = ManagedCloudClient::new(
            &stub.endpoint,
            Some(SecretValue::parse("tok_unknown_session_value_xx").unwrap()),
        )
        .unwrap();
        assert_eq!(
            send(&stale, &idea, &[]).await.err(),
            Some("feedback_sign_in_expired")
        );
        assert!(stub.state.lock().unwrap().feedback.is_empty());

        stub.state.lock().unwrap().feedback_daily_limit = Some(1);
        assert!(send(&anonymous, &idea, &[]).await.is_ok());
        assert_eq!(
            send(&anonymous, &idea, &[]).await.err(),
            Some("feedback_limit_reached")
        );
    }
}
