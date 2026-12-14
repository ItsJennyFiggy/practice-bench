use std::path::Path;

use rusqlite::Connection;

use super::migrations;
use super::models::LibraryError;

/// SQLite-backed store handle for the local PracticeBench library.
pub struct LibraryStore {
    conn: Connection,
}

impl LibraryStore {
    pub fn open_in_memory() -> Result<Self, LibraryError> {
        let mut conn = Connection::open_in_memory()?;
        migrations::apply(&mut conn)?;
        Ok(Self { conn })
    }

    pub fn open_file(path: &Path) -> Result<Self, LibraryError> {
        let mut conn = Connection::open(path)?;
        conn.execute_batch("PRAGMA journal_mode = WAL;")?;
        migrations::apply(&mut conn)?;
        Ok(Self { conn })
    }

    pub fn schema_version(&self) -> Result<u32, LibraryError> {
        self.conn
            .query_row("PRAGMA user_version;", [], |row| row.get(0))
            .map_err(Into::into)
    }

    pub fn connection(&self) -> &Connection {
        &self.conn
    }
}
