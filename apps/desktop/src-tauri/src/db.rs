//! The SQL executor (docs/07 §3.3): the only thing the TypeScript side asks of the database.
//! `query` returns rows as JSON objects (column name → value); `exec_batch` runs statements in
//! one transaction (all or none). Values: null, integers, reals, text, blobs (arrays of bytes).
//! No game logic here (CLAUDE.md: Rust is a thin layer).

use rusqlite::types::{Value, ValueRef};
use rusqlite::{params_from_iter, Connection};
use serde::Deserialize;
use serde_json::{Map, Number, Value as Json};

/// One statement of a batch, as the TypeScript `SqlStatement`.
#[derive(Debug, Deserialize)]
pub struct Statement {
    pub sql: String,
    #[serde(default)]
    pub params: Vec<Json>,
}

/// A JSON parameter as an SQLite value (arrays of 0–255 are blobs).
fn to_value(p: &Json) -> Result<Value, String> {
    Ok(match p {
        Json::Null => Value::Null,
        Json::Bool(b) => Value::Integer(i64::from(*b)),
        Json::Number(n) => match n.as_i64() {
            Some(i) => Value::Integer(i),
            None => Value::Real(n.as_f64().ok_or("number out of range")?),
        },
        Json::String(s) => Value::Text(s.clone()),
        Json::Array(a) => Value::Blob(
            a.iter()
                .map(|x| x.as_u64().filter(|v| *v <= 255).map(|v| v as u8))
                .collect::<Option<Vec<u8>>>()
                .ok_or("a blob must be an array of bytes")?,
        ),
        Json::Object(_) => return Err("objects are not SQL values".into()),
    })
}

fn to_json(v: ValueRef<'_>) -> Json {
    match v {
        ValueRef::Null => Json::Null,
        ValueRef::Integer(i) => Json::Number(i.into()),
        ValueRef::Real(f) => Number::from_f64(f).map(Json::Number).unwrap_or(Json::Null),
        ValueRef::Text(t) => Json::String(String::from_utf8_lossy(t).into_owned()),
        ValueRef::Blob(b) => Json::Array(b.iter().map(|x| Json::Number((*x).into())).collect()),
    }
}

/// Runs one query; rows by column name.
pub fn query(conn: &Connection, sql: &str, params: &[Json]) -> Result<Vec<Json>, String> {
    let values = params.iter().map(to_value).collect::<Result<Vec<_>, _>>()?;
    // Cached: the worker runs the same few statements thousands of times a year (T7-02).
    let mut stmt = conn.prepare_cached(sql).map_err(|e| e.to_string())?;
    let names: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
    let mut rows = stmt
        .query(params_from_iter(values))
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    while let Some(row) = rows.next().map_err(|e| e.to_string())? {
        let mut obj = Map::new();
        for (i, name) in names.iter().enumerate() {
            obj.insert(
                name.clone(),
                to_json(row.get_ref(i).map_err(|e| e.to_string())?),
            );
        }
        out.push(Json::Object(obj));
    }
    Ok(out)
}

/// Runs the statements in one transaction: all or none.
pub fn exec_batch(conn: &mut Connection, statements: &[Statement]) -> Result<(), String> {
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    for s in statements {
        let values = s
            .params
            .iter()
            .map(to_value)
            .collect::<Result<Vec<_>, _>>()?;
        tx.prepare_cached(&s.sql)
            .and_then(|mut st| st.execute(params_from_iter(values)))
            .map_err(|e| format!("{e} (in: {})", s.sql))?;
    }
    tx.commit().map_err(|e| e.to_string())
}

/// Opens (or creates) a database file with the settings the game uses.
pub fn open(path: &std::path::Path) -> Result<Connection, String> {
    let conn = Connection::open(path).map_err(|e| e.to_string())?;
    // WAL with synchronous NORMAL: no fsync on every commit (a crash keeps the file whole and may
    // lose only the last turns, which the autosaves cover; T7-02). The statement cache is larger
    // than rusqlite's default (16) for the worker's many distinct statements.
    conn.execute_batch("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;")
        .map_err(|e| e.to_string())?;
    conn.set_prepared_statement_cache_capacity(256);
    Ok(conn)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn mem() -> Connection {
        Connection::open_in_memory().unwrap()
    }

    #[test]
    fn query_returns_rows_by_column_name_with_every_type() {
        let c = mem();
        let rows = query(
            &c,
            "SELECT ?1 AS n, ?2 AS i, ?3 AS r, ?4 AS t, ?5 AS b",
            &[
                json!(null),
                json!(42),
                json!(1.5),
                json!("étoile"),
                json!([1, 2, 255]),
            ],
        )
        .unwrap();
        assert_eq!(
            rows,
            vec![json!({"n": null, "i": 42, "r": 1.5, "t": "étoile", "b": [1, 2, 255]})]
        );
    }

    #[test]
    fn a_batch_is_all_or_none() {
        let mut c = mem();
        exec_batch(
            &mut c,
            &[Statement {
                sql: "CREATE TABLE x (v INTEGER NOT NULL)".into(),
                params: vec![],
            }],
        )
        .unwrap();
        let bad = exec_batch(
            &mut c,
            &[
                Statement {
                    sql: "INSERT INTO x VALUES (?)".into(),
                    params: vec![json!(1)],
                },
                Statement {
                    sql: "INSERT INTO x VALUES (?)".into(),
                    params: vec![json!(null)],
                },
            ],
        );
        assert!(bad.is_err());
        assert_eq!(
            query(&c, "SELECT COUNT(*) AS n FROM x", &[]).unwrap(),
            vec![json!({"n": 0})]
        );
        exec_batch(
            &mut c,
            &[
                Statement {
                    sql: "INSERT INTO x VALUES (?)".into(),
                    params: vec![json!(1)],
                },
                Statement {
                    sql: "INSERT INTO x VALUES (?)".into(),
                    params: vec![json!(2)],
                },
            ],
        )
        .unwrap();
        assert_eq!(
            query(&c, "SELECT SUM(v) AS s FROM x", &[]).unwrap(),
            vec![json!({"s": 3})]
        );
    }

    #[test]
    fn bad_parameters_are_errors() {
        let c = mem();
        assert!(query(&c, "SELECT ?", &[json!({"a": 1})]).is_err());
        assert!(query(&c, "SELECT ?", &[json!([256])]).is_err());
        assert!(query(&c, "SELEKT 1", &[]).is_err());
    }

    #[test]
    fn open_turns_on_foreign_keys() {
        let dir = std::env::temp_dir().join(format!("etoile-db-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let c = open(&dir.join("t.db")).unwrap();
        assert_eq!(
            query(&c, "PRAGMA foreign_keys", &[]).unwrap(),
            vec![json!({"foreign_keys": 1})]
        );
        drop(c);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
