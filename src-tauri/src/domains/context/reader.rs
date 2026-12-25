use regex::Regex;
use std::collections::HashMap;
use url::Url;

use super::{ReaderContentDto, MAX_READER_CHARS};

#[derive(Debug, Clone)]
enum HtmlNode {
    Element {
        tag: String,
        attrs: HashMap<String, String>,
        children: Vec<HtmlNode>,
    },
    Text(String),
}

const VOID_TAGS: &[&str] = &[
    "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source",
    "track", "wbr",
];

const STRIP_TAGS: &[&str] = &[
    "script", "style", "noscript", "template", "svg", "iframe", "canvas", "video", "audio",
    "object", "embed",
];

const NON_CONTENT_TAGS: &[&str] = &[
    "nav", "header", "footer", "aside", "menu", "form", "dialog", "button", "select", "textarea",
];

const NON_CONTENT_ATTR_KEYS: &[&str] = &[
    "nav",
    "menu",
    "gnb",
    "lnb",
    "hd_",
    "header",
    "footer",
    "breadcrumb",
    "recommend",
    "related",
    "share",
    "myinfo",
    "login",
    "logout",
    "signin",
    "signup",
    "sidebar",
    "comment",
    "banner",
    "popup",
    "modal",
    "toolbar",
];

pub fn extract_reader_content(raw_html: &str, page_url: &str) -> ReaderContentDto {
    let title = extract_meta_content(raw_html, "og:title")
        .or_else(|| extract_tag_text(raw_html, "title"))
        .filter(|t| !t.is_empty())
        .unwrap_or_else(|| "제목 없음".to_string());

    let byline =
        extract_meta_content(raw_html, "author").or_else(|| extract_meta_content(raw_html, "article:author"));
    let site_name = extract_meta_content(raw_html, "og:site_name").or_else(|| {
        Url::parse(page_url)
            .ok()
            .and_then(|u| u.host_str().map(ToString::to_string))
    });

    let precleaned = strip_comments_and_raw_tags(raw_html);
    let mut root = parse_html_tree(&precleaned);
    prune_non_content(&mut root);

    let best = pick_best_candidate(&root).unwrap_or(&root);
    let mut blocks = Vec::new();
    collect_readable_blocks(best, &mut blocks);

    let mut total_chars = 0usize;
    let mut html_parts = Vec::new();
    for (tag, text) in blocks {
        let trimmed = collapse_ws(&text);
        if trimmed.is_empty() {
            continue;
        }
        let remain = MAX_READER_CHARS.saturating_sub(total_chars);
        if remain == 0 {
            break;
        }
        let clipped: String = trimmed.chars().take(remain).collect();
        total_chars += clipped.chars().count();
        let safe_tag = match tag.as_str() {
            "h2" | "h3" | "h4" | "blockquote" | "li" => tag.as_str(),
            _ => "p",
        };
        html_parts.push(format!("<{safe_tag}>{}</{safe_tag}>", escape_html(&clipped)));
    }

    let content_html = if html_parts.is_empty() {
        "<p>표시할 본문 내용이 없습니다.</p>".to_string()
    } else {
        html_parts.join("\n")
    };

    ReaderContentDto {
        title,
        content_html,
        byline,
        site_name,
    }
}

fn strip_comments_and_raw_tags(html: &str) -> String {
    let mut out = html.to_string();
    if let Ok(re_comment) = Regex::new(r"(?is)<!--.*?-->") {
        out = re_comment.replace_all(&out, " ").into_owned();
    }
    // 깨진 주석 잔여물(-->, <!--) 제거
    out = out.replace("-->", " ").replace("<!--", " ");
    for tag in STRIP_TAGS {
        let pattern = format!(r"(?is)<{tag}\b[^>]*>.*?</{tag}>");
        if let Ok(re) = Regex::new(&pattern) {
            out = re.replace_all(&out, " ").into_owned();
        }
    }
    out
}

fn parse_html_tree(html: &str) -> HtmlNode {
    let mut stack: Vec<(String, HashMap<String, String>, Vec<HtmlNode>)> =
        vec![("root".to_string(), HashMap::new(), Vec::new())];
    let bytes = html.as_bytes();
    let mut i = 0usize;
    let len = bytes.len();

    while i < len {
        if bytes[i] == b'<' {
            if let Some(rel_end) = html[i..].find('>') {
                let raw_tag = html[i + 1..i + rel_end].trim();
                i += rel_end + 1;

                if raw_tag.is_empty() || raw_tag.starts_with('!') || raw_tag.starts_with('?') {
                    continue;
                }
                if let Some(closing) = raw_tag.strip_prefix('/') {
                    let close_name = closing
                        .split_whitespace()
                        .next()
                        .unwrap_or("")
                        .to_ascii_lowercase();
                    if let Some(pos) = stack.iter().rposition(|(t, _, _)| t == &close_name) {
                        if pos > 0 {
                            while stack.len() > pos {
                                let (tag, attrs, children) = stack.pop().unwrap_or_default();
                                let node = HtmlNode::Element {
                                    tag,
                                    attrs,
                                    children,
                                };
                                if let Some(parent) = stack.last_mut() {
                                    parent.2.push(node);
                                }
                            }
                        }
                    }
                    continue;
                }

                let self_closing = raw_tag.ends_with('/');
                let inner = raw_tag.trim_end_matches('/').trim();
                let mut parts = inner.splitn(2, |c: char| c.is_whitespace());
                let tag_name = parts.next().unwrap_or("").to_ascii_lowercase();
                if tag_name.is_empty() {
                    continue;
                }
                let attr_str = parts.next().unwrap_or("");
                let attrs = parse_attrs(attr_str);

                if self_closing || VOID_TAGS.contains(&tag_name.as_str()) {
                    if tag_name == "br" {
                        if let Some(parent) = stack.last_mut() {
                            parent.2.push(HtmlNode::Text("\n".to_string()));
                        }
                    } else if let Some(parent) = stack.last_mut() {
                        parent.2.push(HtmlNode::Element {
                            tag: tag_name,
                            attrs,
                            children: Vec::new(),
                        });
                    }
                } else {
                    stack.push((tag_name, attrs, Vec::new()));
                }
                continue;
            }
        }

        let next_lt = html[i..].find('<').map(|p| i + p).unwrap_or(len);
        if next_lt > i {
            let text = decode_entities(&html[i..next_lt]);
            if !text.is_empty() {
                if let Some(parent) = stack.last_mut() {
                    parent.2.push(HtmlNode::Text(text));
                }
            }
            i = next_lt;
        } else {
            i += 1;
        }
    }

    while stack.len() > 1 {
        let (tag, attrs, children) = stack.pop().unwrap_or_default();
        let node = HtmlNode::Element {
            tag,
            attrs,
            children,
        };
        if let Some(parent) = stack.last_mut() {
            parent.2.push(node);
        }
    }

    let (tag, attrs, children) = stack.pop().unwrap_or_default();
    HtmlNode::Element {
        tag,
        attrs,
        children,
    }
}

fn parse_attrs(input: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let Ok(re) = Regex::new(r#"([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?"#)
    else {
        return map;
    };
    for cap in re.captures_iter(input) {
        let key = cap.get(1).map(|m| m.as_str().to_ascii_lowercase()).unwrap_or_default();
        if key.is_empty() {
            continue;
        }
        let val = cap
            .get(2)
            .or_else(|| cap.get(3))
            .or_else(|| cap.get(4))
            .map(|m| decode_entities(m.as_str()))
            .unwrap_or_default();
        map.insert(key, val);
    }
    map
}

fn prune_non_content(node: &mut HtmlNode) {
    if let HtmlNode::Element { children, .. } = node {
        children.retain(|child| !should_drop_node(child));
        for child in children.iter_mut() {
            prune_non_content(child);
        }
    }
}

fn should_drop_node(node: &HtmlNode) -> bool {
    let HtmlNode::Element { tag, attrs, .. } = node else {
        return false;
    };
    if NON_CONTENT_TAGS.contains(&tag.as_str()) {
        return true;
    }
    if attrs.contains_key("hidden") {
        return true;
    }
    if attrs
        .get("aria-hidden")
        .is_some_and(|v| v.eq_ignore_ascii_case("true"))
    {
        return true;
    }
    if let Some(style) = attrs.get("style") {
        let compact: String = style
            .to_ascii_lowercase()
            .chars()
            .filter(|c| !c.is_whitespace())
            .collect();
        if compact.contains("display:none") || compact.contains("visibility:hidden") {
            return true;
        }
    }
    if let Some(role) = attrs.get("role") {
        let r = role.to_ascii_lowercase();
        if matches!(
            r.as_str(),
            "navigation" | "banner" | "contentinfo" | "complementary" | "menu" | "menubar" | "search" | "dialog"
        ) {
            return true;
        }
    }

    if !matches!(tag.as_str(), "html" | "body" | "article" | "main") {
        let combined = format!(
            "{} {} {}",
            attrs.get("id").map(String::as_str).unwrap_or(""),
            attrs.get("class").map(String::as_str).unwrap_or(""),
            attrs
                .get("data-layout-area")
                .map(String::as_str)
                .unwrap_or("")
        )
        .to_ascii_lowercase();

        if NON_CONTENT_ATTR_KEYS.iter().any(|k| combined.contains(k)) {
            return true;
        }

        // 링크 밀도가 높은 메뉴/목록 블록 제거
        if matches!(tag.as_str(), "div" | "ul" | "ol" | "section" | "dl" | "table") {
            let (total_len, link_len, link_count) = text_and_link_stats(node);
            if total_len > 0 && link_count >= 2 {
                let density = (link_len as f64) / (total_len as f64);
                if density > 0.55 && total_len < 1200 {
                    return true;
                }
            }
        }
    }

    false
}

fn text_and_link_stats(node: &HtmlNode) -> (usize, usize, usize) {
    match node {
        HtmlNode::Text(t) => (collapse_ws(t).chars().count(), 0, 0),
        HtmlNode::Element { tag, children, .. } => {
            if tag == "a" {
                let len = plain_text_len(node);
                return (len, len, usize::from(len > 0));
            }
            let mut total = 0;
            let mut link = 0;
            let mut count = 0;
            for ch in children {
                let (t, l, c) = text_and_link_stats(ch);
                total += t;
                link += l;
                count += c;
            }
            (total, link, count)
        }
    }
}

fn plain_text_len(node: &HtmlNode) -> usize {
    match node {
        HtmlNode::Text(t) => collapse_ws(t).chars().count(),
        HtmlNode::Element { children, .. } => children.iter().map(plain_text_len).sum(),
    }
}

fn pick_best_candidate<'a>(node: &'a HtmlNode) -> Option<&'a HtmlNode> {
    let mut best: Option<(&'a HtmlNode, f64)> = None;
    score_candidates(node, &mut best);
    best.map(|(n, _)| n)
}

fn score_candidates<'a>(node: &'a HtmlNode, best: &mut Option<(&'a HtmlNode, f64)>) {
    let HtmlNode::Element {
        tag,
        attrs,
        children,
    } = node
    else {
        return;
    };

    if matches!(tag.as_str(), "article" | "main" | "div" | "section") {
        let (total_len, link_len, _) = text_and_link_stats(node);
        if total_len >= 40 {
            let non_link = total_len.saturating_sub(link_len);
            let p_count = count_paragraphs(node);
            let mut score = (non_link as f64) / 20.0 + (p_count as f64) * 12.0;
            if tag == "article" {
                score += 45.0;
            } else if tag == "main" {
                score += 25.0;
            }
            let id_cls = format!(
                "{} {}",
                attrs.get("id").map(String::as_str).unwrap_or(""),
                attrs.get("class").map(String::as_str).unwrap_or("")
            )
            .to_ascii_lowercase();
            if ["article", "content", "post", "entry", "story", "news", "body"]
                .iter()
                .any(|k| id_cls.contains(k))
            {
                score += 25.0;
            }
            let density = if total_len > 0 {
                (link_len as f64) / (total_len as f64)
            } else {
                0.0
            };
            if density > 0.25 {
                score *= 1.0 - (density - 0.25).min(0.8);
            }
            if best.is_none_or(|(_, s)| score > s) {
                *best = Some((node, score));
            }
        }
    }

    for child in children {
        score_candidates(child, best);
    }
}

fn count_paragraphs(node: &HtmlNode) -> usize {
    match node {
        HtmlNode::Text(_) => 0,
        HtmlNode::Element { tag, children, .. } => {
            let self_cnt = usize::from(tag == "p" && plain_text_len(node) >= 20);
            self_cnt + children.iter().map(count_paragraphs).sum::<usize>()
        }
    }
}

fn collect_readable_blocks(node: &HtmlNode, out: &mut Vec<(String, String)>) {
    match node {
        HtmlNode::Text(t) => {
            let c = collapse_ws(t);
            if c.chars().count() >= 15 {
                out.push(("p".to_string(), c));
            }
        }
        HtmlNode::Element { tag, children, .. } => {
            if matches!(tag.as_str(), "p" | "h2" | "h3" | "h4" | "blockquote" | "li") {
                let text = collect_inline_text(node);
                let trimmed = collapse_ws(&text);
                if !trimmed.is_empty() {
                    out.push((tag.clone(), trimmed));
                }
                return;
            }
            let mut inline_buf = String::new();
            for ch in children {
                match ch {
                    HtmlNode::Text(t) => {
                        if t.contains('\n') {
                            let combined = format!("{inline_buf}{t}");
                            for part in combined.split('\n') {
                                let c = collapse_ws(part);
                                if !c.is_empty() {
                                    out.push(("p".to_string(), c));
                                }
                            }
                            inline_buf.clear();
                        } else {
                            inline_buf.push_str(t);
                        }
                    }
                    HtmlNode::Element { tag: ctag, .. }
                        if matches!(
                            ctag.as_str(),
                            "p" | "div" | "section" | "article" | "h1" | "h2" | "h3" | "h4"
                                | "blockquote" | "ul" | "ol" | "li"
                        ) =>
                    {
                        let c = collapse_ws(&inline_buf);
                        if !c.is_empty() {
                            out.push(("p".to_string(), c));
                        }
                        inline_buf.clear();
                        collect_readable_blocks(ch, out);
                    }
                    _ => {
                        inline_buf.push_str(&collect_inline_text(ch));
                    }
                }
            }
            let rem = collapse_ws(&inline_buf);
            if !rem.is_empty() {
                out.push(("p".to_string(), rem));
            }
        }
    }
}

fn collect_inline_text(node: &HtmlNode) -> String {
    match node {
        HtmlNode::Text(t) => t.clone(),
        HtmlNode::Element { tag, children, .. } => {
            if tag == "br" {
                return "\n".to_string();
            }
            let mut s = String::new();
            for ch in children {
                s.push_str(&collect_inline_text(ch));
            }
            s
        }
    }
}

fn collapse_ws(input: &str) -> String {
    input.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn decode_entities(input: &str) -> String {
    input
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
}

fn extract_tag_inner(html: &str, tag: &str) -> Option<String> {
    let pattern = format!(r"(?is)<{tag}\b[^>]*>(.*?)</{tag}>");
    let re = Regex::new(&pattern).ok()?;
    re.captures(html)
        .and_then(|cap| cap.get(1))
        .map(|m| m.as_str().to_string())
}

fn extract_tag_text(html: &str, tag: &str) -> Option<String> {
    let inner = extract_tag_inner(html, tag)?;
    let no_tags = Regex::new(r"(?is)<[^>]+>")
        .ok()
        .map(|re| re.replace_all(&inner, " ").into_owned())
        .unwrap_or(inner);
    Some(collapse_ws(&decode_entities(&no_tags)))
}

fn extract_meta_content(html: &str, name: &str) -> Option<String> {
    let escaped = regex::escape(name);
    let pattern = format!(
        r#"(?is)<meta\b[^>]*(?:name|property)\s*=\s*["']{escaped}["'][^>]*content\s*=\s*["']([^"']+)["'][^>]*>"#
    );
    let re = Regex::new(&pattern).ok()?;
    re.captures(html)
        .and_then(|cap| cap.get(1))
        .map(|m| decode_entities(m.as_str().trim()))
        .filter(|v| !v.is_empty())
}

fn escape_html(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}
