//! Movies & TV list commands (3.1): the viewer's own lists and the titles in them. The frontend
//! only calls them while the Movies & TV setting is on.

use sqlx::SqlitePool;
use tauri::State;

use crate::db::title_lists::{self as lists, ListItem, TitleList};
use crate::errors::{AppError, ErrorResponse};
use crate::titles::dynamic_lists::{self, ListRules};
use crate::titles::id::TitleId;
use crate::titles::model::SearchPage;
use crate::titles::tmdb::Tmdb;

type CommandResult<T> = Result<T, ErrorResponse>;

const MAX_LISTS: u32 = 200;
const MAX_ITEMS: u32 = 5_000;
const MAX_NAME_CHARS: usize = 100;
const MAX_TITLE_CHARS: usize = 300;
const MAX_POSTER_CHARS: usize = 2_048;

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

/// The name as kept: trimmed, not empty, not too long.
fn clean_name(name: &str) -> Result<String, AppError> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > MAX_NAME_CHARS {
        return Err(AppError::Validation("Invalid list name".into()));
    }
    Ok(name.to_owned())
}

fn check_items(items: &[ListItem]) -> Result<(), AppError> {
    let fits = |item: &ListItem| {
        item.checked_id().is_some()
            && !item.title.trim().is_empty()
            && item.title.chars().count() <= MAX_TITLE_CHARS
            && item
                .poster
                .as_ref()
                .is_none_or(|p| p.chars().count() <= MAX_POSTER_CHARS)
    };
    if items.len() > MAX_ITEMS as usize || !items.iter().all(fits) {
        return Err(AppError::Validation("Invalid list item".into()));
    }
    Ok(())
}

fn check_ids(ids: &[String]) -> Result<(), AppError> {
    let fits = |id: &String| {
        matches!(
            TitleId::parse(id),
            Some(TitleId::Movie(_) | TitleId::Show(_))
        )
    };
    if ids.len() > MAX_ITEMS as usize || !ids.iter().all(fits) {
        return Err(AppError::Validation("Invalid title ID".into()));
    }
    Ok(())
}

#[tauri::command]
pub async fn titles_lists(pool: State<'_, SqlitePool>) -> CommandResult<Vec<TitleList>> {
    Ok(lists::lists(&pool).await?)
}

#[tauri::command]
pub async fn titles_list_items(
    list: i64,
    pool: State<'_, SqlitePool>,
) -> CommandResult<Vec<ListItem>> {
    Ok(lists::items(&pool, list).await?)
}

/// A new list, holding `items` when given (made from the add dialog or a selection).
#[tauri::command]
pub async fn titles_list_create(
    name: String,
    items: Option<Vec<ListItem>>,
    rules: Option<ListRules>,
    pool: State<'_, SqlitePool>,
) -> CommandResult<TitleList> {
    let name = clean_name(&name)?;
    let items = items.unwrap_or_default();
    check_items(&items)?;
    if let Some(rules) = &rules {
        rules.validate()?;
        if !items.is_empty() {
            return Err(AppError::Validation("A dynamic list holds no titles".into()).into());
        }
    }
    if lists::list_count(&pool).await? >= MAX_LISTS {
        return Err(AppError::Validation("Too many lists".into()).into());
    }
    let now = now_ms();
    let mut tx = pool.begin().await.map_err(AppError::from)?;
    let mut list = lists::create(&mut tx, &name, now).await?;
    list.count = u32::try_from(lists::add(&mut tx, list.id, &items, now).await?).unwrap_or(0);
    if rules.is_some() {
        lists::set_rules(&mut tx, list.id, rules.as_ref(), now).await?;
        list.rules = rules;
    }
    tx.commit().await.map_err(AppError::from)?;
    list.covers = items
        .iter()
        .filter_map(|i| i.poster.clone())
        .take(4)
        .collect();
    Ok(list)
}

#[tauri::command]
pub async fn titles_list_rename(
    list: i64,
    name: String,
    pool: State<'_, SqlitePool>,
) -> CommandResult<()> {
    Ok(lists::rename(&pool, list, &clean_name(&name)?, now_ms()).await?)
}

/// Changes a dynamic list's rules.
#[tauri::command]
pub async fn titles_list_set_rules(
    list: i64,
    rules: ListRules,
    pool: State<'_, SqlitePool>,
) -> CommandResult<()> {
    rules.validate()?;
    let mut db = pool.acquire().await.map_err(AppError::from)?;
    if !lists::is_dynamic(&mut db, list).await? {
        return Err(AppError::Validation("Only a dynamic list has rules".into()).into());
    }
    Ok(lists::set_rules(&mut db, list, Some(&rules), now_ms()).await?)
}

/// Page `page` of a dynamic list that looks on TMDB, with the viewer's streaming services.
#[tauri::command]
pub async fn titles_dynamic_page(
    rules: ListRules,
    services: Vec<u64>,
    page: u32,
    pool: State<'_, SqlitePool>,
) -> CommandResult<SearchPage> {
    Ok(dynamic_lists::page(&Tmdb::from_settings(), &pool, &rules, &services, page).await?)
}

#[tauri::command]
pub async fn titles_list_delete(list: i64, pool: State<'_, SqlitePool>) -> CommandResult<()> {
    Ok(lists::delete(&pool, list).await?)
}

#[tauri::command]
pub async fn titles_lists_order(ids: Vec<i64>, pool: State<'_, SqlitePool>) -> CommandResult<()> {
    if ids.len() > MAX_LISTS as usize {
        return Err(AppError::Validation("Too many lists".into()).into());
    }
    Ok(lists::order_lists(&pool, &ids).await?)
}

/// Adds titles to a list; returns how many weren't in it yet.
#[tauri::command]
pub async fn titles_list_add(
    list: i64,
    items: Vec<ListItem>,
    pool: State<'_, SqlitePool>,
) -> CommandResult<u64> {
    check_items(&items)?;
    let mut tx = pool.begin().await.map_err(AppError::from)?;
    if lists::is_dynamic(&mut tx, list).await? {
        return Err(AppError::Validation("A dynamic list holds no titles".into()).into());
    }
    let held = lists::item_count(&mut tx, list).await?;
    if held.saturating_add(u32::try_from(items.len()).unwrap_or(u32::MAX)) > MAX_ITEMS {
        return Err(AppError::Validation("This list is full".into()).into());
    }
    let added = lists::add(&mut tx, list, &items, now_ms()).await?;
    tx.commit().await.map_err(AppError::from)?;
    Ok(added)
}

#[tauri::command]
pub async fn titles_list_remove(
    list: i64,
    ids: Vec<String>,
    pool: State<'_, SqlitePool>,
) -> CommandResult<()> {
    check_ids(&ids)?;
    Ok(lists::remove(&pool, list, &ids, now_ms()).await?)
}

#[tauri::command]
pub async fn titles_list_order(
    list: i64,
    ids: Vec<String>,
    pool: State<'_, SqlitePool>,
) -> CommandResult<()> {
    check_ids(&ids)?;
    Ok(lists::order_items(&pool, list, &ids).await?)
}

/// The lists a movie or show is in.
#[tauri::command]
pub async fn titles_list_memberships(
    id: String,
    pool: State<'_, SqlitePool>,
) -> CommandResult<Vec<i64>> {
    let Some(id @ (TitleId::Movie(_) | TitleId::Show(_))) = TitleId::parse(&id) else {
        return Err(AppError::Validation("Invalid title ID".into()).into());
    };
    Ok(lists::memberships(&pool, id).await?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::titles::model::TitleKind;

    #[test]
    fn names_and_items_are_checked() {
        assert_eq!(clean_name("  Weekend ").unwrap(), "Weekend");
        assert!(clean_name("   ").is_err());
        assert!(clean_name(&"x".repeat(101)).is_err());
        let item = ListItem {
            id: "title:m603".into(),
            kind: TitleKind::Movie,
            tmdb: 603,
            title: "The Matrix".into(),
            year: None,
            poster: None,
            added_at: 0,
        };
        assert!(check_items(std::slice::from_ref(&item)).is_ok());
        assert!(
            check_items(&[ListItem {
                title: " ".into(),
                ..item.clone()
            }])
            .is_err()
        );
        assert!(check_ids(&["title:t1399".into()]).is_ok());
        assert!(check_ids(&["title:e1399:1:1".into()]).is_err());
        assert!(check_ids(&["dQw4w9WgXcQ".into()]).is_err());
    }
}
