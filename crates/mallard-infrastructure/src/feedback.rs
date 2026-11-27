//! The tickets this machine sent through Settings › Feedback: one receipt
//! per ticket in `~/.mallard/feedback.json` (docs/DESIGN_IN_APP_FEEDBACK.md
//! §1). A receipt keeps what reading the ticket's replies will need: the
//! service it went to, its id, and its reply key, the ticket's only
//! credential. The key stays in this file; it never reaches the webview, a
//! DTO, or a log. Reset Mallard removes the file with the rest of
//! `~/.mallard`.
use crate::managed_cloud::client::parse_origin;
use crate::persistence::{
    persistence_guard, read_json_bounded, write_json_atomic, LocalStateRepository,
};
use mallard_domain::SecretValue;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

pub const FEEDBACK_SCHEMA: u32 = 1;
/// The newest receipts kept; an older one drops off the end.
pub const MAX_FEEDBACK_RECEIPTS: usize = 200;
const FEEDBACK_FILE: &str = "feedback.json";
const MAX_FEEDBACK_FILE_BYTES: u64 = 128 * 1024;
const MAX_TICKET_ID_BYTES: usize = 64;

/// One ticket this machine sent.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FeedbackReceipt {
    /// The Mallard Cloud origin the ticket lives on.
    pub service_origin: String,
    pub ticket_id: String,
    pub reply_key: SecretValue,
    /// When the service accepted it, in seconds since the Unix epoch.
    pub sent_at: i64,
}

impl FeedbackReceipt {
    fn validate(&self) -> Result<(), String> {
        parse_origin(&self.service_origin)?;
        if !valid_ticket_id(&self.ticket_id) {
            return Err("feedback ticket id is not a service id".into());
        }
        Ok(())
    }
}

/// A ticket id as the service mints them: a short prefix, an underscore, and
/// letters and digits.
pub fn valid_ticket_id(id: &str) -> bool {
    id.len() <= MAX_TICKET_ID_BYTES
        && id.split_once('_').is_some_and(|(prefix, rest)| {
            !prefix.is_empty()
                && rest.len() >= 6
                && prefix.bytes().all(|byte| byte.is_ascii_lowercase())
                && rest.bytes().all(|byte| byte.is_ascii_alphanumeric())
        })
}

/// What the page shows for a ticket: its last six characters, in capitals.
pub fn ticket_reference(ticket_id: &str) -> String {
    let start = ticket_id.len().saturating_sub(6);
    ticket_id[start..].to_ascii_uppercase()
}

#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FeedbackDocument {
    pub schema: u32,
    /// Newest first.
    pub receipts: Vec<FeedbackReceipt>,
}

impl Default for FeedbackDocument {
    fn default() -> Self {
        Self {
            schema: FEEDBACK_SCHEMA,
            receipts: Vec::new(),
        }
    }
}

impl FeedbackDocument {
    fn validate(&self) -> Result<(), String> {
        if self.schema != FEEDBACK_SCHEMA {
            return Err(format!(
                "feedback receipts schema {} is not {FEEDBACK_SCHEMA}",
                self.schema
            ));
        }
        if self.receipts.len() > MAX_FEEDBACK_RECEIPTS {
            return Err(format!("feedback receipts exceed {MAX_FEEDBACK_RECEIPTS}"));
        }
        self.receipts.iter().try_for_each(FeedbackReceipt::validate)
    }
}

fn feedback_path(repository: &LocalStateRepository) -> PathBuf {
    repository.root().join(FEEDBACK_FILE)
}

/// The receipts on this machine; none when the file does not exist yet.
pub fn load_feedback_receipts(
    repository: &LocalStateRepository,
) -> Result<FeedbackDocument, String> {
    let document: FeedbackDocument = read_json_bounded(
        repository.root(),
        &feedback_path(repository),
        MAX_FEEDBACK_FILE_BYTES,
    )?
    .unwrap_or_default();
    document.validate()?;
    Ok(document)
}

/// Keep one more receipt, newest first, dropping what falls past the cap.
pub fn record_feedback_receipt(
    repository: &LocalStateRepository,
    receipt: FeedbackReceipt,
) -> Result<(), String> {
    receipt.validate()?;
    let _guard = persistence_guard(repository.root())?;
    let mut document = load_feedback_receipts(repository)?;
    document.receipts.retain(|kept| {
        !(kept.ticket_id == receipt.ticket_id && kept.service_origin == receipt.service_origin)
    });
    document.receipts.insert(0, receipt);
    document.receipts.truncate(MAX_FEEDBACK_RECEIPTS);
    write_json_atomic(
        repository.root(),
        &feedback_path(repository),
        &document,
        MAX_FEEDBACK_FILE_BYTES,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn repository() -> (tempfile::TempDir, LocalStateRepository) {
        let home = tempfile::tempdir().unwrap();
        let repository = LocalStateRepository::from_home_dir(home.path()).unwrap();
        (home, repository)
    }

    fn receipt(ticket_id: &str) -> FeedbackReceipt {
        FeedbackReceipt {
            service_origin: "https://mallard-ai.com".into(),
            ticket_id: ticket_id.into(),
            reply_key: SecretValue::parse("fbk_0123456789abcdef0123456789abcdef0123456").unwrap(),
            sent_at: 1_790_000_000,
        }
    }

    #[test]
    fn a_missing_file_holds_no_receipts() {
        let (_home, repository) = repository();
        assert_eq!(
            load_feedback_receipts(&repository).unwrap(),
            FeedbackDocument::default()
        );
    }

    #[test]
    fn receipts_keep_the_newest_first_and_stop_at_the_cap() {
        let (_home, repository) = repository();
        for index in 0..(MAX_FEEDBACK_RECEIPTS + 5) {
            record_feedback_receipt(&repository, receipt(&format!("fbt_{index:016x}"))).unwrap();
        }
        let document = load_feedback_receipts(&repository).unwrap();
        assert_eq!(document.receipts.len(), MAX_FEEDBACK_RECEIPTS);
        assert_eq!(
            document.receipts[0].ticket_id,
            format!("fbt_{:016x}", MAX_FEEDBACK_RECEIPTS + 4)
        );
        assert_eq!(
            document.receipts.last().unwrap().ticket_id,
            format!("fbt_{:016x}", 5)
        );
    }

    #[test]
    fn the_same_ticket_is_kept_once() {
        let (_home, repository) = repository();
        record_feedback_receipt(&repository, receipt("fbt_00000000000000aa")).unwrap();
        record_feedback_receipt(&repository, receipt("fbt_00000000000000aa")).unwrap();
        assert_eq!(
            load_feedback_receipts(&repository).unwrap().receipts.len(),
            1
        );
    }

    #[test]
    fn a_receipt_must_name_a_service_and_a_ticket() {
        let (_home, repository) = repository();
        let mut bad_origin = receipt("fbt_00000000000000aa");
        bad_origin.service_origin = "https://mallard-ai.com/path".into();
        assert!(record_feedback_receipt(&repository, bad_origin).is_err());
        for id in [
            "",
            "fbt_",
            "FBT_123456",
            "fbt_12/456",
            "fbt-1234567",
            &format!("fbt_{}", "a".repeat(64)),
        ] {
            assert!(
                record_feedback_receipt(&repository, receipt(id)).is_err(),
                "{id}"
            );
        }
        assert!(!feedback_path(&repository).exists());
    }

    #[test]
    fn the_file_holds_the_key_and_a_debug_print_does_not() {
        let (_home, repository) = repository();
        let kept = receipt("fbt_00000000000000aa");
        record_feedback_receipt(&repository, kept.clone()).unwrap();
        let written = std::fs::read_to_string(feedback_path(&repository)).unwrap();
        assert!(written.contains(kept.reply_key.expose()));
        assert!(!format!("{kept:?}").contains(kept.reply_key.expose()));
    }

    #[test]
    fn a_reference_is_the_last_six_in_capitals() {
        assert_eq!(ticket_reference("fbt_0000000000a7k2m9"), "A7K2M9");
        assert_eq!(ticket_reference("ab"), "AB");
    }
}
