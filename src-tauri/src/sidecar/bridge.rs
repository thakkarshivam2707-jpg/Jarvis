use hmac::{Hmac, Mac};
use serde_json::Value;
use sha2::Sha256;
use std::collections::BTreeMap;

type HmacSha256 = Hmac<Sha256>;

/// Deterministic canonical float formatter matching TypeScript `formatCanonicalNumber` and Python `format_canonical_number`.
pub fn format_canonical_number(n: f64) -> Result<String, String> {
    if !n.is_finite() {
        return Err("Non-finite float not permitted in signed IPC payload".to_string());
    }
    if n == 0.0 || n.abs() < 0.000_000_5 {
        return Ok("0".to_string());
    }
    if n.abs() >= 1_000_000_000.0 {
        let r = n.round();
        return Ok(format!("{:.0}", r));
    }
    let rounded = (n * 1_000_000.0).round() / 1_000_000.0;
    if rounded == 0.0 {
        return Ok("0".to_string());
    }
    if (rounded - rounded.trunc()).abs() < 1e-9 {
        return Ok(format!("{:.0}", rounded));
    }
    let formatted = format!("{:.6}", rounded);
    let trimmed = formatted.trim_end_matches('0').trim_end_matches('.');
    if trimmed == "-0" || trimmed.is_empty() {
        Ok("0".to_string())
    } else {
        Ok(trimmed.to_string())
    }
}

/// Canonical JSON serialization with sorted keys and fixed non-scientific numeric representation.
pub fn canonicalize_ipc_value(value: &Value) -> Result<String, String> {
    match value {
        Value::Null => Ok("null".to_string()),
        Value::Bool(b) => Ok(if *b { "true" } else { "false" }.to_string()),
        Value::Number(num) => {
            if let Some(i) = num.as_i64() {
                Ok(i.to_string())
            } else if let Some(u) = num.as_u64() {
                Ok(u.to_string())
            } else if let Some(f) = num.as_f64() {
                format_canonical_number(f)
            } else {
                Err("Unsupported number in IPC payload".to_string())
            }
        }
        Value::String(s) => serde_json::to_string(s).map_err(|e| e.to_string()),
        Value::Array(arr) => {
            let mut parts = Vec::with_capacity(arr.len());
            for item in arr {
                parts.push(canonicalize_ipc_value(item)?);
            }
            Ok(format!("[{}]", parts.join(",")))
        }
        Value::Object(map) => {
            let mut sorted: BTreeMap<&String, &Value> = BTreeMap::new();
            for (k, v) in map {
                sorted.insert(k, v);
            }
            let mut parts = Vec::with_capacity(sorted.len());
            for (k, v) in sorted {
                let key_json = serde_json::to_string(k).map_err(|e| e.to_string())?;
                let val_json = canonicalize_ipc_value(v)?;
                parts.push(format!("{}:{}", key_json, val_json));
            }
            Ok(format!("{{{}}}", parts.join(",")))
        }
    }
}

pub fn sign_ipc_frame(secret: &[u8], canonical_payload: &str) -> Result<String, String> {
    let mut mac = HmacSha256::new_from_slice(secret).map_err(|e| e.to_string())?;
    mac.update(canonical_payload.as_bytes());
    Ok(hex::encode(mac.finalize().into_bytes()))
}

pub fn verify_ipc_frame(secret: &[u8], canonical_payload: &str, signature_hex: &str) -> bool {
    let Ok(sig_bytes) = hex::decode(signature_hex) else {
        return false;
    };
    if sig_bytes.len() != 32 {
        return false;
    }
    let Ok(mut mac) = HmacSha256::new_from_slice(secret) else {
        return false;
    };
    mac.update(canonical_payload.as_bytes());
    mac.verify_slice(&sig_bytes).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn test_canonical_float_formatting_and_hmac() {
        let payload = json!({
            "b": 1e-5,
            "a": -2.38e-7,
            "z": -0.0,
            "ts": 1765350000123.0
        });
        let canon = canonicalize_ipc_value(&payload).unwrap();
        assert_eq!(canon, r#"{"a":0,"b":0.00001,"ts":1765350000123,"z":0}"#);
        let sig = sign_ipc_frame(b"secret-key", &canon).unwrap();
        assert!(verify_ipc_frame(b"secret-key", &canon, &sig));
        assert!(!verify_ipc_frame(b"wrong-key", &canon, &sig));
    }
}
