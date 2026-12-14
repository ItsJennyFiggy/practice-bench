use std::collections::BTreeMap;

use rusqlite::{OptionalExtension, TransactionBehavior, params};

use super::models::LibraryError;
use super::store::{LibraryStore, normalize_non_empty};

impl LibraryStore {
    /// Reads an application setting value by key, returning `None` if unset.
    pub fn get_setting(&self, key: &str) -> Result<Option<String>, LibraryError> {
        let key = normalize_non_empty(key, "setting key cannot be empty")?;
        self.connection()
            .query_row(
                "SELECT value FROM app_settings WHERE key = ?1",
                params![key],
                |row| row.get(0),
            )
            .optional()
            .map_err(Into::into)
    }

    /// Persists an application setting key/value pair, keeping `value` verbatim.
    pub fn set_setting(&mut self, key: &str, value: &str) -> Result<(), LibraryError> {
        let key = normalize_non_empty(key, "setting key cannot be empty")?;
        let tx = self
            .conn_mut()
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        tx.execute(
            "INSERT INTO app_settings (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// Removes an application setting by key; succeeds idempotently if unset.
    pub fn delete_setting(&mut self, key: &str) -> Result<(), LibraryError> {
        let key = normalize_non_empty(key, "setting key cannot be empty")?;
        let tx = self
            .conn_mut()
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        tx.execute("DELETE FROM app_settings WHERE key = ?1", params![key])?;
        tx.commit()?;
        Ok(())
    }

    /// Lists all persisted application settings ordered by key.
    pub fn list_settings(&self) -> Result<BTreeMap<String, String>, LibraryError> {
        let mut stmt = self
            .connection()
            .prepare("SELECT key, value FROM app_settings ORDER BY key ASC")?;
        let mut rows = stmt.query([])?;
        let mut settings = BTreeMap::new();
        while let Some(row) = rows.next()? {
            settings.insert(row.get(0)?, row.get(1)?);
        }
        Ok(settings)
    }
}
