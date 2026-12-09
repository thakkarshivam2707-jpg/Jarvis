use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub enum PermissionDecision {
    ALLOW,
    ASK,
    DENY,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PermissionPolicy {
    pub id: String,
    pub scope: String,
    pub target_pattern: String,
    pub decision: PermissionDecision,
    pub max_data_class: String,
}

pub fn evaluate_scope(
    policies: &[PermissionPolicy],
    scope: &str,
    emergency_stop_active: bool,
) -> PermissionDecision {
    if emergency_stop_active {
        return PermissionDecision::DENY;
    }

    // Phase 1 fail-closed rule: terminal & cloud actions never silently allow
    if scope.starts_with("terminal.") || scope.starts_with("ai.cloud") {
        return PermissionDecision::ASK;
    }

    for policy in policies {
        if policy.scope == scope {
            return policy.decision.clone();
        }
    }

    PermissionDecision::ASK
}
