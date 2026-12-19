"use strict";

const STORAGE_KEY = "task-tracker.tasks.v1";
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_TIMEOUT = 2147483647;
const elements = {
    taskForm: document.getElementById("taskForm"),
    taskInput: document.getElementById("taskInput"),
    reminderText: document.getElementById("reminderText"),
    deadlineInput: document.getElementById("deadlineInput"),
    reminderLead: document.getElementById("reminderLead"),
    taskList: document.getElementById("taskList"),
    emptyState: document.getElementById("emptyState"),
    emptyTitle: document.getElementById("emptyTitle"),
    emptyMessage: document.getElementById("emptyMessage"),
    saveStatus: document.getElementById("saveStatus"),
    notice: document.getElementById("notice"),
    completedCount: document.getElementById("completedCount"),
    totalCount: document.getElementById("totalCount"),
    remainingCount: document.getElementById("remainingCount"),
    allCount: document.getElementById("allCount"),
    activeCount: document.getElementById("activeCount"),
    doneCount: document.getElementById("doneCount"),
    progressBar: document.getElementById("progressBar"),
    progressFill: document.getElementById("progressFill"),
    clearCompleted: document.getElementById("clearCompleted"),
    today: document.getElementById("today")
};

let activeFilter = "all";
let noticeTimer = 0;
let reminderTimers = new Map();
let tasks = loadTasks();

elements.today.textContent = new Intl.DateTimeFormat("ru-RU", {
    weekday: "long",
    day: "numeric",
    month: "long"
}).format(new Date());

const initialDeadline = new Date();
initialDeadline.setDate(initialDeadline.getDate() + 8);
initialDeadline.setSeconds(0, 0);
elements.deadlineInput.value = toLocalDateTime(initialDeadline);
elements.deadlineInput.min = toLocalDateTime(new Date());

function toLocalDateTime(date) {
    const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return localDate.toISOString().slice(0, 16);
}

function loadTasks() {
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved === null) return [];

        const parsed = JSON.parse(saved);
        if (!Array.isArray(parsed)) {
            throw new Error("Список задач имеет неверный формат.");
        }

        return parsed.map(task => {
            if (!task || typeof task.id !== "string" ||
                typeof task.title !== "string" ||
                task.title.trim().length === 0 ||
                typeof task.completed !== "boolean"
            ) {
                throw new Error("В сохранённом списке есть некорректная задача.");
            }
            return {
                id: task.id,
                title: task.title,
                completed: task.completed,
                deadlineAt: Number.isFinite(task.deadlineAt) ? task.deadlineAt : null,
                reminderAt: Number.isFinite(task.reminderAt) ? task.reminderAt : null,
                reminderText: typeof task.reminderText === "string"
                    ? task.reminderText
                    : "Готовься",
                reminded: task.reminded === true
            };
        });
    } catch (error) {
        elements.saveStatus.textContent = "Не удалось загрузить сохранённые задачи";
        elements.saveStatus.classList.add("is-error");
        showNotice(`Ошибка загрузки: ${error.message}`);
        return [];
    }
}

function showNotice(message) {
    elements.notice.textContent = message;
    elements.notice.hidden = false;
    window.clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => {
        elements.notice.hidden = true;
    }, 8000);
}

function persistTasks() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
        elements.saveStatus.textContent = "Сохранено в этом браузере";
        elements.saveStatus.classList.remove("is-error");
        return true;
    } catch (error) {
        elements.saveStatus.textContent = "Не удалось сохранить";
        elements.saveStatus.classList.add("is-error");
        showNotice(`Ошибка сохранения: ${error.message}`);
        return false;
    }
}

async function requestNotificationPermission() {
    if (!("Notification" in window)) return false;
    if (Notification.permission === "granted") return true;
    if (Notification.permission === "denied") return false;

    try {
        return await Notification.requestPermission() === "granted";
    } catch (error) {
        showNotice(`Не удалось включить уведомления: ${error.message}`);
        return false;
    }
}

function visibleTasks() {
    if (activeFilter === "active") {
        return tasks.filter(task => !task.completed);
    }
    if (activeFilter === "completed") {
        return tasks.filter(task => task.completed);
    }
    return tasks;
}

function formatDateTime(timestamp) {
    return new Intl.DateTimeFormat("ru-RU", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit"
    }).format(new Date(timestamp));
}

function createTaskElement(task) {
    const item = document.createElement("li");
    item.className = `task-item${task.completed ? " is-completed" : ""}`;

    const checkbox = document.createElement("input");
    checkbox.className = "task-check";
    checkbox.type = "checkbox";
    checkbox.checked = task.completed;
    checkbox.setAttribute("aria-label", `Выполнить задачу: ${task.title}`);
    checkbox.addEventListener("change", () => {
        task.completed = checkbox.checked;
        if (task.completed) {
            clearReminderTimer(task.id);
        } else {
            scheduleTaskReminder(task);
        }
        persistTasks();
        render();
    });

    const content = document.createElement("div");
    content.className = "task-copy";

    const title = document.createElement("span");
    title.className = "task-title";
    title.textContent = task.title;
    content.append(title);

    if (Number.isFinite(task.deadlineAt)) {
        const meta = document.createElement("span");
        meta.className = "task-meta";
        meta.textContent = `Срок: ${formatDateTime(task.deadlineAt)} · Напоминание: ${
            formatDateTime(task.reminderAt)
        } — ${task.reminderText}`;
        content.append(meta);
    } else {
        const meta = document.createElement("span");
        meta.className = "task-meta";
        meta.textContent = "Срок не указан";
        content.append(meta);
    }

    const remove = document.createElement("button");
    remove.className = "delete-button";
    remove.type = "button";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Удалить задачу: ${task.title}`);
    remove.addEventListener("click", () => {
        clearReminderTimer(task.id);
        tasks = tasks.filter(current => current.id !== task.id);
        persistTasks();
        render();
    });

    item.append(checkbox, content, remove);
    return item;
}

function render() {
    const completed = tasks.filter(task => task.completed).length;
    const active = tasks.length - completed;
    const progress = tasks.length === 0
        ? 0
        : Math.round((completed / tasks.length) * 100);

    elements.completedCount.textContent = String(completed);
    elements.totalCount.textContent = String(tasks.length);
    elements.remainingCount.textContent = String(active);
    elements.allCount.textContent = String(tasks.length);
    elements.activeCount.textContent = String(active);
    elements.doneCount.textContent = String(completed);
    elements.progressFill.style.width = `${progress}%`;
    elements.progressBar.setAttribute("aria-valuenow", String(progress));
    elements.clearCompleted.hidden = completed === 0;

    document.querySelectorAll("[data-filter]").forEach(button => {
        const selected = button.dataset.filter === activeFilter;
        button.classList.toggle("is-active", selected);
        button.setAttribute("aria-pressed", String(selected));
    });

    const shown = visibleTasks();
    elements.taskList.replaceChildren(...shown.map(createTaskElement));
    elements.emptyState.hidden = shown.length > 0;

    if (tasks.length === 0) {
        elements.emptyTitle.textContent = "Пока всё чисто";
        elements.emptyMessage.textContent = "Добавьте первую задачу выше.";
    } else if (shown.length === 0 && activeFilter === "active") {
        elements.emptyTitle.textContent = "Все задачи выполнены";
        elements.emptyMessage.textContent = "Отличная работа — можно немного отдохнуть.";
    } else if (shown.length === 0) {
        elements.emptyTitle.textContent = "Выполненных задач пока нет";
        elements.emptyMessage.textContent = "Отмечайте задачи галочкой, когда закончите.";
    }
}

function clearReminderTimer(taskId) {
    const timer = reminderTimers.get(taskId);
    if (timer !== undefined) {
        window.clearTimeout(timer);
        reminderTimers.delete(taskId);
    }
}

function scheduleTaskReminder(task) {
    clearReminderTimer(task.id);
    if (task.completed || task.reminded ||
        !Number.isFinite(task.deadlineAt) ||
        !Number.isFinite(task.reminderAt)
    ) {
        return;
    }

    const now = Date.now();
    if (task.deadlineAt <= now) {
        task.reminded = true;
        persistTasks();
        return;
    }
    if (task.reminderAt <= now) {
        fireReminder(task);
        return;
    }

    const delay = Math.min(task.reminderAt - now, MAX_TIMEOUT);
    const timer = window.setTimeout(() => {
        reminderTimers.delete(task.id);
        if (Date.now() < task.reminderAt) {
            scheduleTaskReminder(task);
        } else {
            fireReminder(task);
        }
    }, delay);
    reminderTimers.set(task.id, timer);
}

function fireReminder(task) {
    if (task.completed || task.reminded || task.deadlineAt <= Date.now()) return;

    task.reminded = true;
    persistTasks();
    const body = `${task.title}. Срок: ${formatDateTime(task.deadlineAt)}.`;

    if ("Notification" in window && Notification.permission === "granted") {
        try {
            new Notification(task.reminderText || "Напоминание", {
                body,
                tag: `task-${task.id}`
            });
        } catch (error) {
            showNotice(`Напоминание: ${task.reminderText} — ${body} (${error.message})`);
        }
    } else {
        showNotice(`Напоминание: ${task.reminderText} — ${body}`);
    }
    render();
}

function scheduleAllReminders() {
    for (const taskId of reminderTimers.keys()) {
        clearReminderTimer(taskId);
    }
    tasks.forEach(scheduleTaskReminder);
}

function checkDueReminders() {
    const now = Date.now();
    tasks.forEach(task => {
        if (!task.completed && !task.reminded &&
            Number.isFinite(task.reminderAt) && task.reminderAt <= now
        ) {
            fireReminder(task);
        }
    });
}

elements.taskForm.addEventListener("submit", async event => {
    event.preventDefault();
    const title = elements.taskInput.value.trim();
    if (!title) {
        elements.taskInput.focus();
        return;
    }

    const deadlineAt = new Date(elements.deadlineInput.value).getTime();
    if (!Number.isFinite(deadlineAt) || deadlineAt <= Date.now()) {
        showNotice("Укажите будущие дату и время срока.");
        elements.deadlineInput.focus();
        return;
    }

    const leadDays = Number(elements.reminderLead.value);
    const reminderDate = new Date(deadlineAt);
    reminderDate.setDate(reminderDate.getDate() - leadDays);
    const reminderAt = reminderDate.getTime();
    if (reminderAt <= Date.now()) {
        showNotice("Напоминание за неделю уже прошло. Выберите более поздний срок или другой вариант.");
        elements.reminderLead.focus();
        return;
    }

    let notificationsAllowed = false;
    if ("Notification" in window) {
        notificationsAllowed = await requestNotificationPermission();
    }

    tasks.unshift({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        title,
        completed: false,
        deadlineAt,
        reminderAt,
        reminderText: elements.reminderText.value.trim() || "Готовься",
        reminded: false
    });
    activeFilter = "all";
    elements.taskInput.value = "";
    const task = tasks[0];
    persistTasks();
    scheduleTaskReminder(task);
    render();
    elements.taskInput.focus();

    if (notificationsAllowed) {
        elements.saveStatus.textContent = "Напоминание включено";
    } else {
        elements.saveStatus.textContent = "Откройте страницу к времени напоминания";
    }
});

document.querySelectorAll("[data-filter]").forEach(button => {
    button.addEventListener("click", () => {
        activeFilter = button.dataset.filter;
        render();
    });
});

elements.clearCompleted.addEventListener("click", () => {
    const completedCount = tasks.filter(task => task.completed).length;
    if (completedCount === 0) return;
    if (!window.confirm(`Удалить выполненные задачи (${completedCount})?`)) return;

    tasks = tasks.filter(task => !task.completed);
    persistTasks();
    render();
});

window.addEventListener("focus", checkDueReminders);
document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") checkDueReminders();
});

render();
scheduleAllReminders();
