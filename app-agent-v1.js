const CONFIG = window.SUPPORT_PORTAL_CONFIG || {};
const SUPABASE_URL = CONFIG.SUPABASE_URL;
const SUPABASE_KEY = CONFIG.SUPABASE_PUBLISHABLE_KEY || CONFIG.SUPABASE_ANON_KEY;
const BUCKET = "case-attachments";
const SESSION_TOKEN_KEY = "supportAgentPortal.supabase.agentToken.v1";
const SESSION_AGENT_KEY = "supportAgentPortal.supabase.agent.v1";
const OPEN_STATUSES = ["New", "In Progress", "Waiting on Customer"];
const CATEGORIES = ["ICT", "Finance Service", "Human Resources"];

let supabaseClient = null;
let currentAgent = loadSessionAgent();
let currentToken = sessionStorage.getItem(SESSION_TOKEN_KEY) || "";
let selectedAgentCaseId = null;
let selectedAgentCase = null;
let selectedAgentMessages = [];
let selectedAgentAttachments = [];
let pendingResolveCaseId = null;
let pendingReplyCase = null;
let cachedAgents = [];
let cachedCases = [];

const $ = (id) => document.getElementById(id);

const navButtons = document.querySelectorAll(".nav-btn");
const pageSections = document.querySelectorAll(".page-section");
const searchInput = $("search-requests");
const statusFilter = $("status-filter");
const categoryFilter = $("category-filter");
const requestList = $("request-list");
const requestDetail = $("request-detail");
const clearButton = $("clear-data");
const settingsButton = $("settings-button");
const statTotal = $("stat-total");
const statOpen = $("stat-open");
const statResolved = $("stat-resolved");
const agentLoginCard = $("agent-login-card");
const agentWorkspace = $("agent-workspace");
const agentLoginForm = $("agent-login-form");
const agentLoginSelect = $("agent-login-select");
const agentLoginPassword = $("agent-login-password");
const agentLoginError = $("agent-login-error");
const currentAgentName = $("current-agent-name");
const agentLogoutButton = $("agent-logout");
const agentForm = $("agent-form");
const agentList = $("agent-list");
const backToAgentInbox = $("back-to-agent-inbox");
const settingsLoginRequired = $("settings-login-required");
const settingsWorkspace = $("settings-workspace");
const settingsCurrentAgent = $("settings-current-agent");
const resolutionModal = $("resolution-modal");
const resolutionForm = $("resolution-form");
const resolutionNotes = $("resolution-notes");
const replyModal = $("reply-modal");
const replyForm = $("reply-form");
const replyToEmails = $("reply-to-emails");
const replyCcEmails = $("reply-cc-emails");
const replySubject = $("reply-subject");
const replyBody = $("reply-body");
const replyAttachments = $("reply-attachments");
const replyFileList = $("reply-file-list");

init().catch((error) => showFatalError(error));

async function init() {
  if (!SUPABASE_URL || !SUPABASE_KEY) throw new Error("Supabase configuration is missing. Check config.js.");
  if (!window.supabase || typeof window.supabase.createClient !== "function") throw new Error("Supabase client library did not load.");
  supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  bindEvents();
  await loadAgents();
  renderAgentArea();
  renderSettings();
  await refreshInboxIfLoggedIn();
}

function bindEvents() {
  navButtons.forEach((button) => button.addEventListener("click", () => switchSection(button.dataset.target)));
  searchInput?.addEventListener("input", renderInboxFromCache);
  statusFilter?.addEventListener("change", refreshInboxIfLoggedIn);
  categoryFilter?.addEventListener("change", refreshInboxIfLoggedIn);
  clearButton?.addEventListener("click", () => showToast("Clear All is disabled to avoid deleting live Supabase data accidentally."));
  settingsButton?.addEventListener("click", () => { switchSection("settings-section"); renderSettings(); });
  backToAgentInbox?.addEventListener("click", () => switchSection("agent-section"));
  agentLoginForm?.addEventListener("submit", handleAgentLogin);
  agentLogoutButton?.addEventListener("click", handleAgentLogout);
  agentForm?.addEventListener("submit", handleAddAgent);
  resolutionForm?.addEventListener("submit", handleResolveSubmit);
  replyForm?.addEventListener("submit", handleReplySubmit);
  replyAttachments?.addEventListener("change", () => renderFileSelection(replyAttachments, replyFileList));
  document.querySelectorAll("[data-close-modal]").forEach((button) => button.addEventListener("click", () => closeModal(button.dataset.closeModal)));
  [resolutionModal, replyModal].forEach((modal) => modal?.addEventListener("click", (event) => { if (event.target === modal) closeModal(modal.id); }));
}

function switchSection(targetId) {
  navButtons.forEach((button) => button.classList.toggle("active", button.dataset.target === targetId));
  pageSections.forEach((section) => section.classList.toggle("active", section.id === targetId));
  if (targetId === "agent-section") renderAgentArea();
  if (targetId === "settings-section") renderSettings();
}

async function rpc(name, args = {}) {
  const { data, error } = await supabaseClient.rpc(name, args);
  if (error) throw new Error(error.message || `Supabase RPC failed: ${name}`);
  if (data && data.success === false) throw new Error(data.message || `Request failed: ${name}`);
  return data;
}

async function loadAgents() {
  try {
    const data = await rpc("list_active_agents");
    cachedAgents = data.agents || [];
    populateAgentLoginSelect();
  } catch (error) {
    cachedAgents = [];
    populateAgentLoginSelect(error.message);
  }
}

function populateAgentLoginSelect(errorMessage = "") {
  if (!agentLoginSelect) return;
  if (errorMessage) {
    agentLoginSelect.innerHTML = `<option value="">Could not load agents</option>`;
    showLoginError(errorMessage);
    return;
  }
  if (!cachedAgents.length) {
    agentLoginSelect.innerHTML = `<option value="">No active agents found</option>`;
    return;
  }
  agentLoginSelect.innerHTML = cachedAgents
    .map((agent) => `<option value="${escapeHtml(agent.email)}">${escapeHtml(agent.first_name)} ${escapeHtml(agent.last_name)} · ${escapeHtml(agent.email)}</option>`)
    .join("");
}

async function handleAgentLogin(event) {
  event.preventDefault();
  hideLoginError();
  const email = agentLoginSelect.value;
  const password = agentLoginPassword.value;
  if (!email || !password) return;

  try {
    const data = await rpc("agent_login", { p_email: email, p_password: password });
    currentToken = data.token;
    currentAgent = data.agent;
    sessionStorage.setItem(SESSION_TOKEN_KEY, currentToken);
    sessionStorage.setItem(SESSION_AGENT_KEY, JSON.stringify(currentAgent));
    agentLoginPassword.value = "";
    renderAgentArea();
    renderSettings();
    await refreshInboxIfLoggedIn();
  } catch (error) { showLoginError(error.message); }
}

function handleAgentLogout() {
  currentToken = "";
  currentAgent = null;
  selectedAgentCaseId = null;
  selectedAgentCase = null;
  cachedCases = [];
  sessionStorage.removeItem(SESSION_TOKEN_KEY);
  sessionStorage.removeItem(SESSION_AGENT_KEY);
  renderAgentArea();
  renderSettings();
}

function renderAgentArea() {
  const loggedIn = Boolean(currentToken && currentAgent);
  agentLoginCard?.classList.toggle("hidden", loggedIn);
  agentWorkspace?.classList.toggle("hidden", !loggedIn);
  if (currentAgentName) currentAgentName.textContent = loggedIn ? `${currentAgent.first_name} ${currentAgent.last_name} · ${currentAgent.email}` : "";
  if (!loggedIn && requestDetail) {
    requestDetail.className = "card detail-panel empty-state";
    requestDetail.innerHTML = `<div class="empty-illustration">🔐</div><h3>Agent login required</h3><p>Log in to view and manage support requests.</p>`;
  }
}

async function refreshInboxIfLoggedIn() {
  if (!currentToken || !currentAgent) return;
  await loadAgents();
  try {
    const data = await rpc("list_agent_cases", {
      p_token: currentToken,
      p_status_filter: normaliseStatusFilter(statusFilter.value),
      p_category_filter: normaliseCategoryFilter(categoryFilter.value),
    });
    cachedCases = data.cases || [];
    renderInboxFromCache();
    if (selectedAgentCaseId) await openAgentCase(selectedAgentCaseId, false);
  } catch (error) {
    if (/expired|invalid/i.test(error.message)) handleAgentLogout();
    showToast(error.message);
  }
}

function renderInboxFromCache() {
  const query = (searchInput.value || "").toLowerCase().trim();
  const filtered = cachedCases.filter((item) => {
    if (!query) return true;
    return [item.case_number, item.customer_name, item.customer_email, item.subject, item.category, item.status, item.assigned_agent_display]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(query));
  });

  statTotal.textContent = String(cachedCases.length);
  statOpen.textContent = String(cachedCases.filter((c) => OPEN_STATUSES.includes(c.status)).length);
  statResolved.textContent = String(cachedCases.filter((c) => c.status === "Resolved").length);

  if (!filtered.length) {
    requestList.innerHTML = `<div class="no-results">No matching cases found.</div>`;
    return;
  }

  requestList.innerHTML = filtered.map((item) => `
    <button type="button" class="request-item case-card-item ${item.id === selectedAgentCaseId ? "active" : ""}" data-case-id="${escapeHtml(item.id)}">
      <span class="case-card-topline">
        <span class="request-number case-card-number">${escapeHtml(item.case_number)}</span>
        <span class="status-pill case-list-status-pill ${statusClass(item.status)}">${escapeHtml(displayStatus(item.status))}</span>
      </span>
      <span class="case-card-subject-line"><strong>${escapeHtml(item.subject || "Untitled request")}</strong> <span class="case-card-customer">— ${escapeHtml(item.customer_name || "Unknown customer")}</span></span>
      <span class="case-card-category-line">Category: ${escapeHtml(item.category || "Uncategorised")}</span>
      <span class="case-card-status-line">${item.assigned_agent_display ? `Assigned to ${escapeHtml(item.assigned_agent_display)}` : "Unassigned"}</span>
    </button>
  `).join("");

  requestList.querySelectorAll("[data-case-id]").forEach((button) => button.addEventListener("click", () => openAgentCase(button.dataset.caseId)));
}

async function openAgentCase(caseId, showLoading = true) {
  if (!currentToken) return;
  selectedAgentCaseId = caseId;
  if (showLoading) {
    requestDetail.className = "card detail-panel empty-state";
    requestDetail.innerHTML = `<div class="empty-illustration">⌛</div><h3>Loading case</h3><p>Retrieving case details...</p>`;
  }
  try {
    const data = await rpc("get_agent_case", { p_token: currentToken, p_case_id: caseId });
    selectedAgentCase = data.case;
    selectedAgentMessages = data.messages || [];
    selectedAgentAttachments = data.attachments || [];
    renderAgentCaseDetail();
    renderInboxFromCache();
  } catch (error) { showToast(error.message); }
}

function renderAgentCaseDetail() {
  const c = selectedAgentCase;
  if (!c) return;
  const isClosed = c.status === "Closed";
  const isResolved = c.status === "Resolved";
  const attachmentsByMessage = groupAttachmentsByMessage(selectedAgentAttachments);
  const initialAttachments = selectedAgentAttachments.filter((a) => !a.message_id);

  requestDetail.className = "card detail-panel";
  requestDetail.innerHTML = `
    <div class="detail-header">
      <div>
        <p class="eyebrow">${escapeHtml(c.case_number)}</p>
        <h3>${escapeHtml(c.subject || "Untitled request")}</h3>
        <p class="request-meta">Submitted ${formatDate(c.created_at)} · ${escapeHtml(c.customer_email)}</p>
      </div>
      <label class="status-badge-select-label" aria-label="Change case status">
        <span class="sr-only">Status</span>
        <select id="agent-status-select" class="status-pill status-select-pill ${statusClass(c.status)}" ${isClosed ? "disabled" : ""} title="Change status">
          ${["New", "In Progress", "Waiting on Customer", "Resolved", "Closed"].map((status) => `<option value="${status}" ${status === c.status ? "selected" : ""}>${displayStatus(status)}</option>`).join("")}
        </select>
      </label>
    </div>
    <div class="status-actions top-action-row" aria-label="Status actions">
      <div class="left-actions">
        <button id="start-work" type="button" class="secondary-btn" ${isStartWorkDisabled(c) ? "disabled" : ""}>${isStartWorkDisabled(c) ? "Work Started" : "Start Work"}</button>
        <button id="awaiting-info-case" type="button" class="secondary-btn" ${isClosed || isResolved || c.status === "Waiting on Customer" ? "disabled" : ""}>Awaiting Info</button>
        <button id="resolve-case" type="button" class="primary-btn" ${isClosed || isResolved ? "disabled" : ""}>Resolve</button>
        <button id="agent-reopen-case" type="button" class="secondary-btn ${isResolved ? "" : "hidden"}">Re-open case</button>
      </div>
      <button id="open-reply-modal" type="button" class="primary-btn reply-top-btn" ${isClosed ? "disabled" : ""}>Reply to Customer</button>
    </div>
    <div class="detail-grid">
      <section><h4>Customer</h4><p>${escapeHtml(c.customer_name || "")}<br>${escapeHtml(c.customer_email || "")}</p></section>
      <section><h4>Category</h4><select id="agent-category-select" class="detail-select" ${isClosed ? "disabled" : ""}>${CATEGORIES.map((category) => `<option value="${category}" ${category === c.category ? "selected" : ""}>${category}</option>`).join("")}</select></section>
      <section><h4>Assigned agent</h4><select id="agent-assignee-select" class="detail-select" ${isClosed ? "disabled" : ""}>${renderAgentOptions(c.assigned_agent_id)}</select><p class="hint">Assignment is only visible to agents.</p></section>
    </div>
    <section class="request-message"><h4>Request details</h4><p>${nl2br(escapeHtml(c.description || ""))}</p></section>
    ${initialAttachments.length ? `<section class="attachments-section"><h4>Initial attachments</h4>${renderAttachmentList(initialAttachments)}</section>` : ""}
    <section class="update-panel"><h4>Add internal note</h4><textarea id="agent-internal-note-text" rows="5" placeholder="Internal note only visible to agents..." ${isClosed ? "disabled" : ""}></textarea><button id="add-internal-note" type="button" class="primary-btn" ${isClosed ? "disabled" : ""}>Add Internal Note</button><p class="hint">Customer-facing replies use the Reply to Customer button at the top right.</p></section>
    <section class="timeline-section"><h4>Activity</h4><div class="timeline">${renderTimeline(selectedAgentMessages, attachmentsByMessage, false)}</div></section>
  `;

  $("start-work")?.addEventListener("click", handleStartWork);
  $("awaiting-info-case")?.addEventListener("click", handleAwaitingInfo);
  $("resolve-case")?.addEventListener("click", () => openResolveModal(c.id));
  $("agent-reopen-case")?.addEventListener("click", handleAgentReopenCase);
  $("open-reply-modal")?.addEventListener("click", () => openReplyModal(c));
  $("agent-status-select")?.addEventListener("change", handleAgentStatusChange);
  $("agent-category-select")?.addEventListener("change", handleAgentCategoryChange);
  $("agent-assignee-select")?.addEventListener("change", handleAgentAssigneeChange);
  $("add-internal-note")?.addEventListener("click", handleAddInternalNote);
  bindDownloadButtons(requestDetail);
}

function isStartWorkDisabled(caseData) {
  if (!caseData) return true;
  return caseData.status === "Closed" || caseData.status === "Resolved" || caseData.status === "In Progress" || caseData.status === "Waiting on Customer" || Boolean(caseData.assigned_agent_id);
}

async function handleStartWork() {
  if (!selectedAgentCase || isStartWorkDisabled(selectedAgentCase)) return;
  try {
    await rpc("agent_start_work", { p_token: currentToken, p_case_id: selectedAgentCase.id });
    await refreshInboxIfLoggedIn();
    showToast("Case assigned to you and set to In Progress.");
  } catch (error) { showToast(error.message); }
}

async function handleAwaitingInfo() {
  if (!selectedAgentCase || selectedAgentCase.status === "Closed" || selectedAgentCase.status === "Resolved") return;
  try {
    await rpc("agent_change_status", { p_token: currentToken, p_case_id: selectedAgentCase.id, p_status: "Waiting on Customer" });
    await refreshInboxIfLoggedIn();
    showToast("Case set to Awaiting Info.");
  } catch (error) { showToast(error.message); }
}

function openResolveModal(caseId) {
  pendingResolveCaseId = caseId;
  resolutionNotes.value = "";
  openModal("resolution-modal");
}

async function handleResolveSubmit(event) {
  event.preventDefault();
  if (!pendingResolveCaseId) return;
  try {
    await rpc("agent_resolve_case", { p_token: currentToken, p_case_id: pendingResolveCaseId, p_resolution_notes: resolutionNotes.value.trim() });
    closeModal("resolution-modal");
    await refreshInboxIfLoggedIn();
    showToast("Case resolved.");
  } catch (error) { showToast(error.message); }
}

async function handleAgentReopenCase() {
  if (!selectedAgentCase) return;
  try {
    await rpc("agent_reopen_case", { p_token: currentToken, p_case_id: selectedAgentCase.id });
    await refreshInboxIfLoggedIn();
    showToast("Case re-opened.");
  } catch (error) { showToast(error.message); }
}

async function handleAgentStatusChange(event) {
  if (!selectedAgentCase) return;
  try {
    await rpc("agent_change_status", { p_token: currentToken, p_case_id: selectedAgentCase.id, p_status: event.target.value });
    await refreshInboxIfLoggedIn();
    showToast(`Status changed to ${displayStatus(event.target.value)}.`);
  } catch (error) { showToast(error.message); await openAgentCase(selectedAgentCase.id, false); }
}

async function handleAgentCategoryChange(event) {
  if (!selectedAgentCase) return;
  try {
    await rpc("agent_change_category", { p_token: currentToken, p_case_id: selectedAgentCase.id, p_category: event.target.value });
    await refreshInboxIfLoggedIn();
    showToast("Category updated.");
  } catch (error) { showToast(error.message); await openAgentCase(selectedAgentCase.id, false); }
}

async function handleAgentAssigneeChange(event) {
  if (!selectedAgentCase) return;
  const assignedId = event.target.value;
  if (!assignedId) { showToast("Select an agent to assign this case."); await openAgentCase(selectedAgentCase.id, false); return; }
  try {
    await rpc("agent_assign_case", { p_token: currentToken, p_case_id: selectedAgentCase.id, p_assigned_agent_id: assignedId });
    await refreshInboxIfLoggedIn();
    showToast("Case assignment updated.");
  } catch (error) { showToast(error.message); await openAgentCase(selectedAgentCase.id, false); }
}

async function handleAddInternalNote() {
  if (!selectedAgentCase) return;
  const textarea = $("agent-internal-note-text");
  const body = textarea.value.trim();
  if (!body) { showToast("Type an internal note before adding it."); return; }
  try {
    await rpc("agent_add_internal_note", { p_token: currentToken, p_case_id: selectedAgentCase.id, p_body: body });
    await openAgentCase(selectedAgentCase.id, false);
    showToast("Internal note added.");
  } catch (error) { showToast(error.message); }
}

function openReplyModal(caseData) {
  pendingReplyCase = caseData;
  replyToEmails.value = caseData.customer_email || "";
  replyCcEmails.value = "";
  replySubject.value = `${caseData.case_number} - ${caseData.subject || "Support request"}`;
  replyBody.value = `Hello ${getCustomerFirstName(caseData)},\n\n\n\nKind regards,\n${formatAgentDisplayName(currentAgent)}`;
  if (replyAttachments) replyAttachments.value = "";
  renderFileSelection(replyAttachments, replyFileList);
  openModal("reply-modal");
}

async function handleReplySubmit(event) {
  event.preventDefault();
  if (!pendingReplyCase) return;
  const toEmails = parseEmailList(replyToEmails.value);
  const ccEmails = parseEmailList(replyCcEmails.value);
  const subject = replySubject.value.trim();
  const body = replyBody.value.trim();
  const files = Array.from(replyAttachments.files || []);
  if (!toEmails.length) { showToast("Add at least one To email address."); return; }
  if (!subject || !body) { showToast("Add a subject and body before sending."); return; }

  setFormBusy(replyForm, true);
  try {
    const data = await rpc("agent_send_customer_reply", {
      p_token: currentToken,
      p_case_id: pendingReplyCase.id,
      p_to_emails: toEmails,
      p_cc_emails: ccEmails,
      p_email_subject: subject,
      p_body: body,
    });
    if (files.length) {
      await uploadAgentAttachments(files, {
        caseNumber: pendingReplyCase.case_number,
        caseId: pendingReplyCase.id,
        messageId: data.message_id,
        visibleToCustomer: true,
      });
    }
    closeModal("reply-modal");
    await refreshInboxIfLoggedIn();
    showToast("Reply saved to customer portal.");
  } catch (error) { showToast(error.message); }
  finally { setFormBusy(replyForm, false); }
}

async function handleAddAgent(event) {
  event.preventDefault();
  if (!currentToken) { showToast("Log in before adding agents."); return; }
  const firstName = $("agent-first-name").value.trim();
  const lastName = $("agent-last-name").value.trim();
  const email = $("agent-email").value.trim();
  const password = $("agent-password").value.trim();
  try {
    await rpc("create_agent", { p_token: currentToken, p_first_name: firstName, p_last_name: lastName, p_email: email, p_password: password });
    agentForm.reset();
    await loadAgents();
    renderSettings();
    if (selectedAgentCase) await openAgentCase(selectedAgentCase.id, false);
    showToast("Agent added.");
  } catch (error) { showToast(error.message); }
}

function renderSettings() {
  const loggedIn = Boolean(currentToken && currentAgent);
  settingsLoginRequired?.classList.toggle("hidden", loggedIn);
  settingsWorkspace?.classList.toggle("hidden", !loggedIn);
  if (settingsCurrentAgent) settingsCurrentAgent.textContent = loggedIn ? `${currentAgent.first_name} ${currentAgent.last_name} · ${currentAgent.email}` : "";
  if (!agentList) return;
  if (!cachedAgents.length) { agentList.innerHTML = `<div class="no-results">No agents found.</div>`; return; }
  agentList.innerHTML = cachedAgents.map((agent) => `
    <div class="agent-list-item">
      <strong>${escapeHtml(agent.first_name)} ${escapeHtml(agent.last_name)}</strong>
      <span>${escapeHtml(agent.email)}</span>
      <small>Displays to customers as ${escapeHtml(agent.display_name || formatAgentDisplayName(agent))}</small>
    </div>
  `).join("");
}

async function uploadAgentAttachments(files, { caseNumber, caseId, messageId, visibleToCustomer }) {
  for (const file of files) {
    const filePath = buildFilePath(caseNumber, messageId || "agent-files", file.name);
    await uploadFile(filePath, file);
    await rpc("agent_register_attachment", {
      p_token: currentToken,
      p_case_id: caseId,
      p_message_id: messageId,
      p_file_name: file.name,
      p_file_path: filePath,
      p_file_size: file.size,
      p_mime_type: file.type || "application/octet-stream",
      p_visible_to_customer: visibleToCustomer,
    });
  }
}

async function uploadFile(filePath, file) {
  const { error } = await supabaseClient.storage.from(BUCKET).upload(filePath, file, { upsert: false, contentType: file.type || "application/octet-stream" });
  if (error) throw new Error(error.message || "Attachment upload failed.");
}

async function downloadAttachment(filePath, fileName) {
  try {
    const { data, error } = await supabaseClient.storage.from(BUCKET).download(filePath);
    if (error) throw error;
    const url = URL.createObjectURL(data);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName || "attachment";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } catch (error) { showToast(error.message || "Could not download attachment."); }
}

function bindDownloadButtons(container) {
  container.querySelectorAll("[data-download-path]").forEach((button) => button.addEventListener("click", () => downloadAttachment(button.dataset.downloadPath, button.dataset.fileName)));
}

function renderTimeline(messages, attachmentsByMessage, customerView) {
  if (!messages.length) return `<div class="no-results">No activity yet.</div>`;
  const sortedMessages = [...messages].sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
  return sortedMessages.map((message) => {
    const attachments = attachmentsByMessage.get(message.id) || [];
    return `
      <article class="timeline-item ${message.visible_to_customer === false ? "internal" : ""}">
        <div class="timeline-topline">
          <strong>${escapeHtml(message.author_display || "System")}</strong>
          <span>${escapeHtml(labelForMessage(message))} · ${formatDate(message.created_at)}</span>
        </div>
        ${message.email_subject ? `<p class="email-subject"><strong>Subject:</strong> ${escapeHtml(message.email_subject)}</p>` : ""}
        ${message.to_emails && message.to_emails.length ? `<p class="email-meta"><strong>To:</strong> ${escapeHtml(message.to_emails.join(", "))}</p>` : ""}
        ${message.cc_emails && message.cc_emails.length ? `<p class="email-meta"><strong>CC:</strong> ${escapeHtml(message.cc_emails.join(", "))}</p>` : ""}
        <p>${nl2br(escapeHtml(message.body || ""))}</p>
        ${attachments.length ? renderAttachmentList(attachments) : ""}
        ${!customerView && message.visible_to_customer === false ? `<span class="internal-badge">Internal only</span>` : ""}
      </article>`;
  }).join("");
}

function renderAttachmentList(attachments) {
  if (!attachments || !attachments.length) return "";
  return `<ul class="attachment-list">${attachments.map((attachment) => `
    <li>
      <span>📎 ${escapeHtml(attachment.file_name)} ${attachment.file_size ? `<small>(${formatBytes(Number(attachment.file_size))})</small>` : ""}</span>
      <button type="button" class="link-btn" data-download-path="${escapeHtml(attachment.file_path)}" data-file-name="${escapeHtml(attachment.file_name)}">Download</button>
    </li>`).join("")}</ul>`;
}

function groupAttachmentsByMessage(attachments) {
  const map = new Map();
  (attachments || []).forEach((attachment) => {
    const key = attachment.message_id || "__initial";
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(attachment);
  });
  return map;
}

function parseEmailList(value) { return String(value || "").split(/[;,]/).map((item) => item.trim()).filter(Boolean); }

function buildFilePath(caseNumber, folder, filename) {
  const safeCase = String(caseNumber || "case").replace(/[^a-z0-9_-]/gi, "-");
  const safeFolder = String(folder || "files").replace(/[^a-z0-9_-]/gi, "-");
  const safeName = String(filename || "attachment").replace(/[^a-z0-9._-]/gi, "-");
  const unique = (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
  return `${safeCase}/${safeFolder}/${unique}-${safeName}`;
}

function getCustomerFirstName(caseData) {
  const explicitFirstName = String(caseData?.customer_first_name || "").trim();
  if (explicitFirstName) return explicitFirstName;
  const fullName = String(caseData?.customer_name || "Customer").trim();
  return fullName.split(/\s+/)[0] || "Customer";
}

function normaliseStatusFilter(value) {
  const clean = String(value || "").trim();
  if (!clean || clean === "All") return "All Statuses";
  return clean;
}

function normaliseCategoryFilter(value) {
  const clean = String(value || "").trim();
  if (!clean || clean === "All" || clean === "All Categories") return "All Categories";
  return normaliseCategoryForBackend(clean);
}

function normaliseCategoryForBackend(value) {
  const clean = String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
  if (clean === "ict") return "ICT";
  if (["finance", "financial service", "financial services", "finance service", "finance services"].includes(clean)) return "Finance Service";
  if (["human resources", "hr"].includes(clean)) return "Human Resources";
  return String(value || "").trim();
}

function formatAgentDisplayName(agent) {
  if (!agent) return "Support Agent";
  const first = String(agent.first_name || "").trim();
  const lastInitial = String(agent.last_name || "").trim().charAt(0);
  return [first, lastInitial].filter(Boolean).join(" ") || "Support Agent";
}

function renderAgentOptions(selectedId) {
  const options = [`<option value="">Unassigned</option>`];
  options.push(...cachedAgents.map((agent) => `<option value="${escapeHtml(agent.id)}" ${agent.id === selectedId ? "selected" : ""}>${escapeHtml(agent.first_name)} ${escapeHtml(agent.last_name)} · ${escapeHtml(agent.email)}</option>`));
  return options.join("");
}

function loadSessionAgent() {
  try { const stored = sessionStorage.getItem(SESSION_AGENT_KEY); return stored ? JSON.parse(stored) : null; } catch { return null; }
}

function labelForMessage(message) {
  const labels = { agent_reply: "Reply to Customer", customer_reply: "Customer reply", internal_note: "Internal note", resolution: "Resolution notes", reopen_request: "Re-open request", system: "System update", message: "Message" };
  return labels[message.message_type] || "Message";
}

function displayStatus(status) { return status === "Waiting on Customer" ? "Awaiting Info" : String(status || ""); }
function statusClass(status) { return `status-${String(status || "").toLowerCase().replace(/\s+/g, "-")}`; }

function formatDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("en-AU", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, index)).toFixed(index ? 1 : 0)} ${units[index]}`;
}

function escapeHtml(value) { return String(value ?? "").replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[char])); }
function nl2br(value) { return String(value).replace(/\n/g, "<br>"); }

function renderFileSelection(input, list) {
  if (!list) return;
  const files = Array.from(input?.files || []);
  list.innerHTML = files.length ? files.map((file) => `<li>${escapeHtml(file.name)} <span>${formatBytes(file.size)}</span></li>`).join("") : "";
}

function openModal(id) {
  const modal = $(id);
  if (!modal) { showToast("Popup could not be opened. Refresh the page and try again."); return; }
  modal.classList.remove("hidden");
  const firstField = modal.querySelector("input, textarea, select, button");
  if (firstField) setTimeout(() => firstField.focus(), 0);
}

function closeModal(id) {
  $(id)?.classList.add("hidden");
  if (id === "reply-modal") pendingReplyCase = null;
  if (id === "resolution-modal") pendingResolveCaseId = null;
}

function showLoginError(message) {
  if (!agentLoginError) return;
  agentLoginError.textContent = message;
  agentLoginError.classList.remove("hidden");
}

function hideLoginError() {
  if (!agentLoginError) return;
  agentLoginError.textContent = "";
  agentLoginError.classList.add("hidden");
}

function showToast(message) {
  let toast = $("app-toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "app-toast";
    toast.className = "app-toast";
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 4200);
}

function showFatalError(error) {
  document.body.innerHTML = `<main class="fatal-error card"><h1>Agent Portal could not start</h1><p>${escapeHtml(error.message)}</p><p>Check config.js, your Supabase project URL/key, and internet access.</p></main>`;
}

function setFormBusy(form, busy) {
  form?.querySelectorAll("button, input, textarea, select").forEach((element) => { element.disabled = busy; });
}
