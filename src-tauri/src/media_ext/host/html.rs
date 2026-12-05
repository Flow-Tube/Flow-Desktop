//! `flow.html`: CSS selection over a parsed document, with jsdom's `textContent`/`outerHTML`
//! semantics. Scripts never run and nothing is loaded.

use scraper::{ElementRef, Html, Selector};
use serde::{Deserialize, Serialize, Serializer};

#[derive(Deserialize, Default)]
pub struct SelectOpts {
    attr: Option<String>,
    #[serde(default)]
    html: bool,
}

#[derive(Serialize)]
pub struct HtmlNode {
    text: String,
    html: String,
    #[serde(serialize_with = "in_source_order")]
    attrs: Vec<(String, String)>,
}

fn in_source_order<S: Serializer>(
    attrs: &[(String, String)],
    serializer: S,
) -> Result<S::Ok, S::Error> {
    serializer.collect_map(attrs.iter().map(|(name, value)| (name, value)))
}

fn selector(css: &str) -> Result<Selector, String> {
    Selector::parse(css).map_err(|error| format!("html: '{css}' is not a valid selector: {error}"))
}

pub fn select(doc: &Html, css: &str, o: &SelectOpts) -> Result<Vec<String>, String> {
    let selector = selector(css)?;
    let elements = doc.select(&selector);
    Ok(match &o.attr {
        Some(attr) => elements
            .filter_map(|e| e.value().attr(attr).map(str::to_string))
            .collect(),
        None if o.html => elements.map(|e| e.html()).collect(),
        None => elements.map(text_content).collect(),
    })
}

pub fn select_all(doc: &Html, css: &str) -> Result<Vec<HtmlNode>, String> {
    let selector = selector(css)?;
    Ok(doc
        .select(&selector)
        .map(|e| HtmlNode {
            text: text_content(e),
            html: e.html(),
            attrs: e
                .value()
                .attrs
                .iter()
                .map(|(name, value)| {
                    let name = match &name.prefix {
                        Some(prefix) => format!("{prefix}:{}", name.local),
                        None => name.local.to_string(),
                    };
                    (name, value.to_string())
                })
                .collect(),
        })
        .collect())
}

fn text_content(element: ElementRef<'_>) -> String {
    element.text().collect()
}

/// Documents parsed by `flow.html.parse` during one call; dropped with it.
#[derive(Default)]
pub struct Docs(Vec<Html>);

/// Parsed documents one call may hold at once.
const MAX_DOCS: usize = 64;

impl Docs {
    pub fn parse(&mut self, html: &str) -> Result<u32, String> {
        if self.0.len() >= MAX_DOCS {
            return Err(format!(
                "html: more than {MAX_DOCS} parsed documents in one call"
            ));
        }
        let id = u32::try_from(self.0.len()).map_err(|_| "html: too many documents".to_string())?;
        self.0.push(Html::parse_document(html));
        Ok(id)
    }

    pub fn get(&self, id: u32) -> Result<&Html, String> {
        usize::try_from(id)
            .ok()
            .and_then(|id| self.0.get(id))
            .ok_or_else(|| "html: unknown document".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PAGE: &str = r#"<html><body><div class="a" data-x="1" id="m">Hi <b>there</b><script>var s=1</script></div><a href="/x">x</a><a>y</a></body></html>"#;

    #[test]
    fn select_returns_text_attrs_or_html() {
        let doc = Html::parse_document(PAGE);
        assert_eq!(
            select(&doc, "div.a", &SelectOpts::default()).unwrap(),
            ["Hi therevar s=1"]
        );
        let attr = SelectOpts {
            attr: Some("href".into()),
            html: false,
        };
        assert_eq!(select(&doc, "a", &attr).unwrap(), ["/x"]);
        let html = SelectOpts {
            attr: None,
            html: true,
        };
        assert_eq!(select(&doc, "b", &html).unwrap(), ["<b>there</b>"]);
    }

    #[test]
    fn select_all_keeps_attribute_order() {
        let doc = Html::parse_document(r#"<p id="m" class="a" data-x="1">t</p>"#);
        let nodes = select_all(&doc, "#m").unwrap();
        let json = serde_json::to_string(&nodes[0]).unwrap();
        let json = &json[json.find("\"attrs\":").unwrap() + 8..json.len() - 1];
        assert_eq!(json, r#"{"id":"m","class":"a","data-x":"1"}"#);
        assert_eq!(nodes[0].html, r#"<p id="m" class="a" data-x="1">t</p>"#);
    }

    #[test]
    fn bad_selectors_are_errors() {
        let doc = Html::parse_document(PAGE);
        assert!(select(&doc, "div[", &SelectOpts::default()).is_err());
    }
}
