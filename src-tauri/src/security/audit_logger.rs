use sha2::{Digest, Sha256};

#[derive(Debug, Clone)]
pub struct AuditChainRecord {
    pub seq: i64,
    pub id: String,
    pub timestamp: String,
    pub actor: String,
    pub module: String,
    pub action: String,
    pub target: Option<String>,
    pub data_class: String,
    pub outcome: String,
    pub details_redacted_json: String,
    pub prev_hash: String,
    pub entry_hash: String,
}

pub fn compute_entry_hash(
    seq: i64,
    timestamp: &str,
    actor: &str,
    module: &str,
    action: &str,
    outcome: &str,
    details_redacted_json: &str,
    prev_hash: &str,
) -> String {
    let material = format!(
        "{}|{}|{}|{}|{}|{}|{}|{}",
        seq, timestamp, actor, module, action, outcome, details_redacted_json, prev_hash
    );
    let mut hasher = Sha256::new();
    hasher.update(material.as_bytes());
    hex::encode(hasher.finalize())
}

pub fn verify_chain(records: &[AuditChainRecord]) -> Result<(), i64> {
    let mut expected_prev = "GENESIS".to_string();
    for rec in records {
        if rec.prev_hash != expected_prev {
            return Err(rec.seq);
        }
        let calculated = compute_entry_hash(
            rec.seq,
            &rec.timestamp,
            &rec.actor,
            &rec.module,
            &rec.action,
            &rec.outcome,
            &rec.details_redacted_json,
            &rec.prev_hash,
        );
        if calculated != rec.entry_hash {
            return Err(rec.seq);
        }
        expected_prev = rec.entry_hash.clone();
    }
    Ok(())
}
