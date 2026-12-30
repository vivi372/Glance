use std::time::{Duration, Instant};

pub(super) const EXECUTION_BUDGET: Duration = Duration::from_secs(120);
pub(super) const WAIT_BUDGET: Duration = Duration::from_secs(90);
#[allow(dead_code)]
pub(super) const HITL_SINGLE_WAIT_CAP: Duration = Duration::from_secs(300);
pub(super) const WALL_CLOCK_CAP: Duration = Duration::from_secs(420);

/// 실행(`execution_budget`), 대기(`wait_budget`), HITL 일시정지(`hitl_pause`), 전체 상한(`wall_clock_cap`)을 독립 추적합니다.
#[allow(dead_code)]
#[derive(Debug, Clone)]
pub(super) struct TaskBudgetTracker {
    started_at: Instant,
    exec_used: Duration,
    wait_used: Duration,
    hitl_paused: Duration,
    exec_budget: Duration,
    wait_budget: Duration,
    wall_cap: Duration,
    in_wait_started: Option<Instant>,
    in_hitl_started: Option<Instant>,
    last_exec_tick: Instant,
}

impl TaskBudgetTracker {
    pub fn new() -> Self {
        let now = Instant::now();
        Self {
            started_at: now,
            exec_used: Duration::ZERO,
            wait_used: Duration::ZERO,
            hitl_paused: Duration::ZERO,
            exec_budget: EXECUTION_BUDGET,
            wait_budget: WAIT_BUDGET,
            wall_cap: WALL_CLOCK_CAP,
            in_wait_started: None,
            in_hitl_started: None,
            last_exec_tick: now,
        }
    }

    #[cfg(test)]
    pub fn with_limits(exec_budget: Duration, wait_budget: Duration, wall_cap: Duration) -> Self {
        let mut tracker = Self::new();
        tracker.exec_budget = exec_budget;
        tracker.wait_budget = wait_budget;
        tracker.wall_cap = wall_cap;
        tracker
    }

    pub fn flush_exec(&mut self) {
        let now = Instant::now();
        if self.in_wait_started.is_none() && self.in_hitl_started.is_none() {
            self.exec_used += now.saturating_duration_since(self.last_exec_tick);
        }
        self.last_exec_tick = now;
    }

    pub fn enter_wait(&mut self) {
        self.flush_exec();
        if self.in_wait_started.is_none() {
            self.in_wait_started = Some(Instant::now());
        }
    }

    pub fn exit_wait(&mut self) {
        let now = Instant::now();
        if let Some(started) = self.in_wait_started.take() {
            self.wait_used += now.saturating_duration_since(started);
        }
        self.last_exec_tick = now;
    }

    pub fn enter_hitl(&mut self) {
        self.flush_exec();
        if self.in_hitl_started.is_none() {
            self.in_hitl_started = Some(Instant::now());
        }
    }

    pub fn exit_hitl(&mut self) {
        let now = Instant::now();
        if let Some(started) = self.in_hitl_started.take() {
            self.hitl_paused += now.saturating_duration_since(started);
        }
        self.last_exec_tick = now;
    }

    #[allow(dead_code)]
    pub fn is_exec_exhausted(&mut self) -> bool {
        self.flush_exec();
        self.exec_used >= self.exec_budget
    }

    #[allow(dead_code)]
    pub fn is_wait_exhausted(&self) -> bool {
        let extra = self
            .in_wait_started
            .map(|s| Instant::now().saturating_duration_since(s))
            .unwrap_or(Duration::ZERO);
        self.wait_used + extra >= self.wait_budget
    }

    #[allow(dead_code)]
    pub fn remaining_wait(&self) -> Duration {
        let extra = self
            .in_wait_started
            .map(|s| Instant::now().saturating_duration_since(s))
            .unwrap_or(Duration::ZERO);
        self.wait_budget.saturating_sub(self.wait_used + extra)
    }

    #[allow(dead_code)]
    pub fn remaining_exec(&mut self) -> Duration {
        self.flush_exec();
        self.exec_budget.saturating_sub(self.exec_used)
    }

    #[allow(dead_code)]
    pub fn is_wall_cap_exceeded(&self) -> bool {
        self.started_at.elapsed() >= self.wall_cap
    }

    #[cfg(test)]
    pub fn record_wait_for_test(&mut self, d: Duration) {
        self.wait_used += d;
    }

    #[cfg(test)]
    pub fn record_exec_for_test(&mut self, d: Duration) {
        self.exec_used += d;
    }

    #[cfg(test)]
    pub fn record_hitl_for_test(&mut self, d: Duration) {
        self.hitl_paused += d;
    }

    pub fn snapshot_ms(&mut self) -> (u128, u128, u128) {
        self.flush_exec();
        (
            self.exec_used.as_millis(),
            self.wait_used.as_millis(),
            self.hitl_paused.as_millis(),
        )
    }
}
