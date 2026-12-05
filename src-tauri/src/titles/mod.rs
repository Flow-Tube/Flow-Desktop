//! Movies & TV without any sources: TMDB browsing, the watchlist and what has been watched.
//! Nothing here knows about extensions (`media_ext`) or `YouTube`.

#![allow(clippy::must_use_candidate)]

pub mod air_notify;
pub mod anilist;
pub mod anilist_details;
pub mod anime;
pub mod anime_chart;
pub mod backup;
pub mod brands;
pub mod browse;
pub mod browse_filters;
pub mod calendar;
pub mod catalog;
pub mod collection;
pub mod company;
pub mod content_filter;
pub mod continue_watching;
pub mod dynamic_lists;
pub mod episode_ratings;
pub mod export;
pub mod extras;
pub mod facts;
pub mod filename;
pub mod filler;
pub mod hero;
pub mod id;
pub mod images;
pub mod import;
pub mod local_match;
pub mod media;
pub mod model;
pub mod person;
pub mod recap;
pub mod search;
pub mod services;
pub mod skips;
pub mod tmdb;
pub mod tracker;
pub mod tracking;
pub mod watch_order;
