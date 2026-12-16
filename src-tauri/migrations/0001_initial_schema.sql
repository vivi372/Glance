-- Glance 초기 스키마 (11개 테이블)

-- 1) tab_groups (소유 도메인: browser)
CREATE TABLE tab_groups (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    color TEXT NOT NULL,
    is_collapsed INTEGER NOT NULL DEFAULT 0 CHECK (is_collapsed IN (0, 1)),
    order_index INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX idx_tab_groups_order ON tab_groups (order_index ASC);

-- 2) tabs (소유 도메인: browser)
CREATE TABLE tabs (
    id TEXT PRIMARY KEY,
    group_id TEXT,
    url TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '새 탭',
    order_index INTEGER NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
    is_sleeping INTEGER NOT NULL DEFAULT 0 CHECK (is_sleeping IN (0, 1)),
    is_pinned INTEGER NOT NULL DEFAULT 0 CHECK (is_pinned IN (0, 1)),
    is_muted INTEGER NOT NULL DEFAULT 0 CHECK (is_muted IN (0, 1)),
    last_active_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (group_id) REFERENCES tab_groups (id) ON DELETE SET NULL
);

CREATE INDEX idx_tabs_order ON tabs (order_index ASC);

-- 3) bookmarks (소유 도메인: browser)
CREATE TABLE bookmarks (
    id TEXT PRIMARY KEY,
    url TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE INDEX idx_bookmarks_created ON bookmarks (created_at DESC);

-- 4) browsing_history (소유 도메인: browser)
CREATE TABLE browsing_history (
    id TEXT PRIMARY KEY,
    url TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    visit_count INTEGER NOT NULL DEFAULT 1,
    last_visited_at TEXT NOT NULL
);

CREATE INDEX idx_history_last_visited ON browsing_history (last_visited_at DESC);

-- 5) downloads (소유 도메인: browser)
CREATE TABLE downloads (
    id TEXT PRIMARY KEY,
    tab_id TEXT,
    url TEXT NOT NULL,
    file_name TEXT NOT NULL,
    save_path TEXT NOT NULL,
    total_bytes INTEGER,
    received_bytes INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed', 'failed', 'cancelled')),
    error_message TEXT,
    started_at TEXT NOT NULL,
    completed_at TEXT
);

CREATE INDEX idx_downloads_started ON downloads (started_at DESC);

-- 6) site_boosts (소유 도메인: browser)
CREATE TABLE site_boosts (
    id TEXT PRIMARY KEY,
    domain_pattern TEXT NOT NULL UNIQUE,
    custom_css TEXT NOT NULL DEFAULT '',
    custom_js TEXT NOT NULL DEFAULT '',
    is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 7) chat_sessions (소유 도메인: ai_agent)
CREATE TABLE chat_sessions (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL DEFAULT '새 대화',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 8) chat_messages (소유 도메인: ai_agent)
CREATE TABLE chat_messages (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'tool', 'system')),
    content TEXT NOT NULL,
    attachments_json TEXT,
    is_aborted INTEGER NOT NULL DEFAULT 0 CHECK (is_aborted IN (0, 1)),
    created_at TEXT NOT NULL,
    FOREIGN KEY (session_id) REFERENCES chat_sessions (id) ON DELETE CASCADE
);

CREATE INDEX idx_messages_session_created ON chat_messages (session_id, created_at ASC);

-- 9) app_settings (소유 도메인: settings)
CREATE TABLE app_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 10) blocked_domains (소유 도메인: security)
CREATE TABLE blocked_domains (
    id TEXT PRIMARY KEY,
    domain_pattern TEXT NOT NULL UNIQUE,
    is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
    created_at TEXT NOT NULL
);

-- 11) site_permissions (소유 도메인: settings)
CREATE TABLE site_permissions (
    id TEXT PRIMARY KEY,
    domain TEXT NOT NULL,
    permission_type TEXT NOT NULL CHECK (permission_type IN ('camera', 'microphone', 'geolocation', 'notifications')),
    decision TEXT NOT NULL CHECK (decision IN ('allow', 'deny')),
    updated_at TEXT NOT NULL,
    UNIQUE (domain, permission_type)
);
