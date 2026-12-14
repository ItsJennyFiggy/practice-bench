use rusqlite::{Connection, Row, TransactionBehavior, params};
use uuid::Uuid;

use super::models::{LibraryError, MidiBindingRecord};
use super::store::{LibraryStore, normalize_non_empty, query_song};

impl LibraryStore {
    /// Creates or updates a global MIDI binding for `action`.
    pub fn upsert_global_midi_binding(
        &mut self,
        action: &str,
        trigger_spec: &str,
    ) -> Result<MidiBindingRecord, LibraryError> {
        let action = normalize_non_empty(action, "MIDI action cannot be empty")?;
        let spec = normalize_non_empty(trigger_spec, "MIDI trigger specification cannot be empty")?;

        let tx = self
            .conn_mut()
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        tx.execute(
            "INSERT INTO midi_bindings (id, song_id, action, trigger_spec, disabled)
             VALUES (?1, NULL, ?2, ?3, 0)
             ON CONFLICT(action) WHERE song_id IS NULL
             DO UPDATE SET trigger_spec = excluded.trigger_spec, disabled = 0",
            params![Uuid::new_v4().to_string(), action, spec],
        )?;
        let record = tx.query_row(
            "SELECT id, song_id, action, trigger_spec, disabled
             FROM midi_bindings WHERE song_id IS NULL AND action = ?1",
            params![action],
            row_to_midi_binding,
        )?;
        tx.commit()?;
        Ok(record)
    }

    /// Deletes a global MIDI binding by action; succeeds idempotently if absent.
    pub fn delete_global_midi_binding(&mut self, action: &str) -> Result<(), LibraryError> {
        let action = normalize_non_empty(action, "MIDI action cannot be empty")?;
        let tx = self
            .conn_mut()
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        tx.execute(
            "DELETE FROM midi_bindings WHERE song_id IS NULL AND action = ?1",
            params![action],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// Creates or updates a per-song MIDI binding override (custom trigger or explicit disable).
    pub fn upsert_song_midi_override(
        &mut self,
        song_id: &str,
        action: &str,
        trigger_spec: Option<&str>,
        disabled: bool,
    ) -> Result<MidiBindingRecord, LibraryError> {
        let action = normalize_non_empty(action, "MIDI action cannot be empty")?;
        let normalized_spec = match (disabled, trigger_spec) {
            (true, Some(_)) => {
                return Err(LibraryError::InvalidInput(
                    "disabled MIDI override cannot specify a trigger",
                ));
            }
            (true, None) => None,
            (false, None) => {
                return Err(LibraryError::InvalidInput(
                    "MIDI trigger specification cannot be empty",
                ));
            }
            (false, Some(spec)) => Some(normalize_non_empty(
                spec,
                "MIDI trigger specification cannot be empty",
            )?),
        };

        let tx = self
            .conn_mut()
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        query_song(&tx, song_id)?;
        tx.execute(
            "INSERT INTO midi_bindings (id, song_id, action, trigger_spec, disabled)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(song_id, action) WHERE song_id IS NOT NULL
             DO UPDATE SET trigger_spec = excluded.trigger_spec, disabled = excluded.disabled",
            params![
                Uuid::new_v4().to_string(),
                song_id,
                action,
                normalized_spec,
                i64::from(disabled),
            ],
        )?;
        let record = tx.query_row(
            "SELECT id, song_id, action, trigger_spec, disabled
             FROM midi_bindings WHERE song_id = ?1 AND action = ?2",
            params![song_id, action],
            row_to_midi_binding,
        )?;
        tx.commit()?;
        Ok(record)
    }

    /// Removes a per-song MIDI override so the song falls back to any global default.
    pub fn reset_song_midi_override(
        &mut self,
        song_id: &str,
        action: &str,
    ) -> Result<(), LibraryError> {
        let action = normalize_non_empty(action, "MIDI action cannot be empty")?;
        let tx = self
            .conn_mut()
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        query_song(&tx, song_id)?;
        tx.execute(
            "DELETE FROM midi_bindings WHERE song_id = ?1 AND action = ?2",
            params![song_id, action],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// Lists global MIDI bindings, plus song overrides (globals first) when `song_id` is supplied.
    pub fn list_midi_bindings(
        &self,
        song_id: Option<&str>,
    ) -> Result<Vec<MidiBindingRecord>, LibraryError> {
        match song_id {
            Some(id) => {
                query_song(self.connection(), id)?;
                collect_bindings(
                    self.connection(),
                    "SELECT id, song_id, action, trigger_spec, disabled
                     FROM midi_bindings WHERE song_id IS NULL OR song_id = ?1
                     ORDER BY song_id IS NOT NULL ASC, action ASC",
                    params![id],
                )
            }
            None => collect_bindings(
                self.connection(),
                "SELECT id, song_id, action, trigger_spec, disabled
                 FROM midi_bindings WHERE song_id IS NULL ORDER BY action ASC",
                params![],
            ),
        }
    }
}

fn collect_bindings<P: rusqlite::Params>(
    conn: &Connection,
    sql: &str,
    params: P,
) -> Result<Vec<MidiBindingRecord>, LibraryError> {
    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map(params, row_to_midi_binding)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
}

fn row_to_midi_binding(row: &Row<'_>) -> rusqlite::Result<MidiBindingRecord> {
    let raw_disabled: i64 = row.get(4)?;
    let disabled = match raw_disabled {
        0 => false,
        1 => true,
        _ => {
            return Err(rusqlite::Error::FromSqlConversionFailure(
                4,
                rusqlite::types::Type::Integer,
                "invalid boolean midi_bindings.disabled".into(),
            ));
        }
    };

    Ok(MidiBindingRecord {
        id: row.get(0)?,
        song_id: row.get(1)?,
        action: row.get(2)?,
        trigger_spec: row.get(3)?,
        disabled,
    })
}
