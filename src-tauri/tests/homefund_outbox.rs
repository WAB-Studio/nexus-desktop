//! Test plan, flow 2 for HomeFund (RF-10, RF-11), through the outbox to the fake HomeFund: its warnings on a write
//! come back with the save and stay in the history, and a retried old debt never adds the person twice.

mod common;

use std::collections::BTreeMap;
use std::sync::Arc;

use common::{FakeSecrets, temp_store};
use nexus_lib::adapters::mcp::McpServers;
use nexus_lib::adapters::supabase::{SupabaseAuth, SupabaseConfig};
use nexus_lib::core::command::Command;
use nexus_lib::core::outbox::{Outbox, warnings};
use nexus_lib::modules::homefund::{self, HomeFundConnector};
use nexus_lib::ports::{ModuleConnector, PortError, Store};
use nexus_lib::testing::fakes::{self, Fakes};
use serde_json::json;
use tauri::async_runtime::block_on;

async fn fake_homefund() -> (Arc<Fakes>, Arc<HomeFundConnector>) {
    let fakes = Arc::new(Fakes::default());
    let (base, _) = fakes::serve(fakes.clone()).await.unwrap();
    let config = SupabaseConfig {
        url: "http://127.0.0.1:9".into(),
        publishable_key: "sb_publishable_test".into(),
    };
    let auth = Arc::new(SupabaseAuth::new(config, Arc::new(FakeSecrets::default())));
    let servers = Arc::new(McpServers::new(BTreeMap::new(), auth));
    servers.use_fakes(Some(base));
    (fakes, Arc::new(HomeFundConnector::new(servers)))
}

#[test]
fn homefund_warnings_come_back_with_the_save_and_stay_in_the_history() {
    block_on(async {
        let (_, connector) = fake_homefund().await;
        let store = temp_store();
        let outbox = Outbox::new(store.clone());
        outbox.connect(connector);
        let command = Command::new(
            homefund::ID,
            "expense",
            json!({ "description": "Visa", "amountCents": 100, "fromAccountId": "acc-bank", "categoryId": "c0000000-0000-4000-8000-000000000004", "occurredAt": "2026-12-09" }),
        );

        let answer = outbox.confirm_answer(&command).await.unwrap().unwrap();

        let said = ["This category reads like a debt payment"];
        assert_eq!(warnings(&answer), said);
        assert_eq!(store.history().await.unwrap()[0].warnings, said);
    });
}

#[test]
fn a_retried_old_debt_never_adds_the_person_twice() {
    block_on(async {
        let (fakes, connector) = fake_homefund().await;
        let owed = |cents| {
            Command::new(
                homefund::ID,
                "already_owed",
                json!({ "name": "Ana", "amountCents": cents, "currency": "COP", "since": "2026-03-01" }),
            )
        };
        let command = owed(38_576_600);

        // The first answer was lost: the outbox sends the same command again.
        connector.execute(&command).await.unwrap();
        connector.execute(&command).await.unwrap();
        let created = |fakes: &Fakes| {
            let calls = fakes.received().remove("homefund").unwrap_or_default();
            calls
                .iter()
                .filter(|call| call["tool"] == "create_person")
                .count()
        };
        assert_eq!(created(&fakes), 1);

        // Someone already in HomeFund with another debt, or none, is changed there, never added again.
        for other in [
            owed(100),
            Command::new(
                homefund::ID,
                "already_owed",
                json!({ "name": "test person", "amountCents": 100, "currency": "COP", "since": "2026-03-01" }),
            ),
        ] {
            assert!(matches!(
                connector.execute(&other).await,
                Err(PortError::Refused {
                    code: "homefund.errors.personExists",
                    ..
                })
            ));
        }
        assert_eq!(created(&fakes), 1);
    });
}
