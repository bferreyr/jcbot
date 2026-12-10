let currentUserId = null;
let sseConnection = null;
let calendar = null;
let allUsers = [];
let currentUserData = null;

const navChats = document.getElementById('navChats');
const navAgenda = document.getElementById('navAgenda');
const navMetrics = document.getElementById('navMetrics');
const chatsSidebar = document.getElementById('chatsSidebar');
const chatArea = document.getElementById('chatArea');
const agendaArea = document.getElementById('agendaArea');
const metricsArea = document.getElementById('metricsArea');

const contactsList = document.getElementById('contactsList');
const messagesContainer = document.getElementById('messagesContainer');
const chatHeader = document.getElementById('chatHeader');
const chatUserName = document.getElementById('chatUserName');
const chatUserPhone = document.getElementById('chatUserPhone');
const searchInput = document.getElementById('searchInput');
const navLinks = document.getElementById('navLinks');

// Mobile Menu Toggle
function toggleMobileMenu() {
    navLinks.classList.toggle('show');
}

// Sidebar toggle on mobile
function toggleSidebar() {
    if (window.innerWidth <= 768) {
        chatsSidebar.classList.toggle('open');
    }
}

// Open sidebar initially on mobile if in chats view
function initMobileView() {
    if (window.innerWidth <= 768 && navChats.classList.contains('active')) {
        chatsSidebar.classList.add('open');
    }
}

// Initialize
async function init() {
    await loadMe();
    applyRoles();
    
    let savedTab = localStorage.getItem('activeTab') || 'chats';
    
    // Default tab logic based on role
    if (currentUserData?.role === 'JUNIOR') {
        savedTab = 'agenda';
    } else if (savedTab === 'metrics' && currentUserData?.role !== 'ADMIN') {
        savedTab = 'chats';
    } else if (savedTab === 'staff' && currentUserData?.role !== 'ADMIN') {
        savedTab = 'chats';
    } else if (savedTab === 'followups' && currentUserData?.role !== 'ADMIN' && currentUserData?.role !== 'DIOS') {
        savedTab = 'chats';
    }

    switchTab(savedTab);

    if (currentUserData?.role !== 'JUNIOR') {
        await loadUsers();
    } else {
        // If junior, just init calendar
        initCalendar();
    }
    
    searchInput.addEventListener('input', (e) => {
        filterUsers(e.target.value);
    });
    
    
    initMobileView();
    setupSSE();
}

function setupSSE() {
    if (sseConnection) return;
    sseConnection = new EventSource('/api/stream');
    sseConnection.onmessage = (event) => {
        try {
            const data = JSON.parse(event.data);
            if (data.type === 'update') {
                // Background update users list (maintains UI state)
                if (currentUserData?.role !== 'JUNIOR') {
                    loadUsersSilent();
                }
                // Refresh chat if open
                if (currentUserId && document.getElementById('navChats').classList.contains('active')) {
                    loadMessages(currentUserId, true);
                }
                // Refresh follow-ups if open
                const navFu = document.getElementById('navFollowUps');
                if (navFu && navFu.classList.contains('active')) {
                    loadFollowUps();
                }
            }
        } catch (e) {
            console.error("SSE parse error", e);
        }
    };
}

async function loadUsersSilent() {
    try {
        const response = await fetch('/api/users');
        if (response.ok) {
            const users = await response.json();
            allUsers = users;
            renderUsers(users);
            renderContactsTable(users);
        }
    } catch (error) {
        console.error('Error in silent user reload:', error);
    }
}

async function loadMe() {
    try {
        const res = await fetch('/api/auth/me');
        if (res.status === 401) {
            window.location.href = '/login.html';
            return;
        }
        const data = await res.json();
        currentUserData = data.user;
    } catch (e) {
        console.error(e);
    }
}

function applyRoles() {
    if (!currentUserData) return;
    const role = currentUserData.role;
    
    if (role === 'ADMIN') {
        document.getElementById('navMetrics').style.display = 'flex';
        document.getElementById('navStaff').style.display = 'flex';
    }
    if (role === 'ADMIN' || role === 'DIOS') {
        const navProducts = document.getElementById('navProducts');
        if(navProducts) navProducts.style.display = 'flex';
        const navBotData = document.getElementById('navBotData');
        if(navBotData) navBotData.style.display = 'flex';
        const navFollowUps = document.getElementById('navFollowUps');
        if(navFollowUps) navFollowUps.style.display = 'flex';
    }
    
    if (role === 'JUNIOR') {
        document.getElementById('navChats').style.display = 'none';
        document.getElementById('chatsSidebar').style.display = 'none';
        document.getElementById('chatArea').style.display = 'none';
    }
    
    if (role === 'JUNIOR' || role === 'EXPERTO') {
        document.getElementById('btnNewCampaign').style.display = 'none';
        document.getElementById('chatInputArea').style.display = 'none';
        document.getElementById('botToggleWrapper').style.display = 'none';
    }
}

// Fetch users from API
async function loadUsers() {
    try {
        const response = await fetch('/api/users');
        if (response.status === 401) {
            window.location.href = '/login.html';
            return;
        }
        const users = await response.json();
        allUsers = users;
        renderUsers(users);
        renderContactsTable(users);
    } catch (error) {
        console.error('Error loading users:', error);
    }
}

async function logout() {
    try {
        await fetch('/api/auth/logout', { method: 'POST' });
        window.location.href = '/login.html';
    } catch (e) {
        console.error("Error logging out", e);
    }
}

function renderContactsTable(users) {
    const tbody = document.getElementById('contactsTableBody');
    if (!tbody) return; // Si no estamos en la vista de métricas o no cargó
    
    tbody.innerHTML = '';
    
    if (users.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" style="text-align:center">No hay contactos registrados.</td></tr>';
        return;
    }
    
    users.forEach(user => {
        const tr = document.createElement('tr');
        const statusClass = (user.status || 'LEAD').toLowerCase();
        
        const messageCount = user._count?.messages || 0;
        const appointmentCount = user._count?.appointments || 0;
        const displayName = user.name || user.phone;
        
        tr.innerHTML = `
            <td>
                <div style="display:flex; align-items:center; gap:10px;">
                    <i class='bx bx-user' style="color:var(--text-secondary)"></i>
                    ${displayName}
                </div>
            </td>
            <td><span class="status-badge ${statusClass}">${user.status || 'LEAD'}</span></td>
            <td>${messageCount} <i class='bx bx-message-rounded-dots' style="color:var(--text-secondary)"></i></td>
            <td>${appointmentCount} <i class='bx bx-calendar' style="color:var(--text-secondary)"></i></td>
        `;
        tbody.appendChild(tr);
    });
}

function renderUsers(users) {
    contactsList.innerHTML = '';
    
    if (users.length === 0) {
        contactsList.innerHTML = '<div style="padding: 20px; color: var(--text-secondary); text-align: center;">No hay conversaciones.</div>';
        return;
    }

    users.forEach(user => {
        const div = document.createElement('div');
        div.className = `contact-item ${currentUserId === user.id ? 'active' : ''}`;
        div.dataset.userId = user.id;
        div.dataset.search = (user.name || user.phone).toLowerCase();
        
        const initial = (user.name ? user.name.charAt(0) : user.phone.charAt(0)).toUpperCase();
        
        const statusClass = (user.status || 'LEAD').toLowerCase();
        
        let sentimentEmoji = '';
        if (user.sentiment === 'FELIZ') sentimentEmoji = '😊';
        else if (user.sentiment === 'FRUSTRADO') sentimentEmoji = '😠';
        
        const urgencyIcon = user.isUrgent ? `<i class='bx bxs-error urgency-indicator' title="Urgente"></i>` : '';
        const unreadIndicator = user.hasUnreadMessages ? `<div class="unread-dot"></div>` : '';
        
        div.innerHTML = `
            <div class="avatar-placeholder">${initial}</div>
            <div class="contact-info">
                <div class="contact-name">
                    ${user.name || 'Desconocido'}
                    <span class="status-badge ${statusClass}">${user.status || 'LEAD'}</span>
                    <span class="sentiment-icon">${sentimentEmoji}</span>
                    ${urgencyIcon}
                    ${unreadIndicator}
                </div>
                <div class="contact-phone"><i class='bx bx-phone'></i> ${user.phone}</div>
                ${user.lastIntent ? `<div class="contact-intent"><i class='bx bx-target-lock'></i> ${user.lastIntent}</div>` : ''}
            </div>
        `;
        
        div.addEventListener('click', () => selectUser(user));
        contactsList.appendChild(div);
    });
}

function filterUsers(query) {
    const q = query.toLowerCase();
    const items = contactsList.querySelectorAll('.contact-item');
    items.forEach(item => {
        if (item.dataset.search.includes(q)) {
            item.style.display = 'flex';
        } else {
            item.style.display = 'none';
        }
    });
}

function selectUser(user) {
    currentUserId = user.id;
    
    // Update UI active state
    document.querySelectorAll('.contact-item').forEach(el => el.classList.remove('active'));
    const activeEl = document.querySelector(`.contact-item[data-user-id="${user.id}"]`);
    if (activeEl) activeEl.classList.add('active');
    
    // Update Header
    chatHeader.style.display = 'flex';
    document.getElementById('chatInputArea').style.display = 'flex';
    chatUserName.textContent = user.name || 'Desconocido';
    chatUserPhone.innerHTML = `<i class='bx bx-phone'></i> ${user.phone}`;
    
    // Toggle state
    const botToggle = document.getElementById('botToggle');
    const botStatusText = document.getElementById('botStatusText');
    botToggle.checked = !user.botPaused;
    botStatusText.textContent = user.botPaused ? 'Bot Pausado' : 'Bot Activo';
    
    const initial = (user.name ? user.name.charAt(0) : user.phone.charAt(0)).toUpperCase();
    document.getElementById('chatAvatar').textContent = initial;
    
    // Load Messages
    loadMessages(user.id);
    
    // Close sidebar on mobile
    if (window.innerWidth <= 768) {
        chatsSidebar.classList.remove('open');
    }
}

async function loadMessages(userId, silent = false) {
    try {
        const response = await fetch(`/api/users/${userId}/messages`);
        const messages = await response.json();
        renderMessages(messages, silent);
    } catch (error) {
        console.error('Error loading messages:', error);
    }
}

function renderMessages(messages, silent) {
    if (!silent) {
        messagesContainer.innerHTML = '';
    }
    
    const currentMsgCount = messagesContainer.querySelectorAll('.message').length;
    
    if (silent && messages.length === currentMsgCount) {
        return; 
    }
    
    messagesContainer.innerHTML = '';
    
    if (messages.length === 0) {
        messagesContainer.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon"><i class='bx bx-message-square-dots'></i></div>
                <p>No hay mensajes en esta conversación.</p>
            </div>
        `;
        return;
    }
    
    messages.forEach(msg => {
        const div = document.createElement('div');
        let msgClass = msg.role;
        if (msg.isHuman) msgClass += ' human';
        div.className = `message ${msgClass}`; 
        
        const date = new Date(msg.createdAt);
        const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        
        const content = msg.content.replace(/\n/g, '<br>');
        
        let sentByHTML = '';
        if (msg.isHuman && msg.sentByName) {
            sentByHTML = `<div style="font-size: 0.7rem; color: rgba(255,255,255,0.7); margin-top: 5px;"><i class='bx bx-user'></i> Enviado por: ${msg.sentByName}</div>`;
        }
        
        div.innerHTML = `
            <div class="message-content">${content}${sentByHTML}</div>
            <span class="message-time">${timeStr}</span>
        `;
        
        messagesContainer.appendChild(div);
    });
    
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

// Navigation Tabs
function switchTab(tab) {
    navLinks.classList.remove('show'); // close mobile nav
    
    navChats.classList.remove('active');
    navAgenda.classList.remove('active');
    navMetrics.classList.remove('active');
    if (document.getElementById('navStaff')) document.getElementById('navStaff').classList.remove('active');
    if (document.getElementById('navProducts')) document.getElementById('navProducts').classList.remove('active');
    if (document.getElementById('navBotData')) document.getElementById('navBotData').classList.remove('active');
    if (document.getElementById('navFollowUps')) document.getElementById('navFollowUps').classList.remove('active');
    
    chatsSidebar.style.display = 'none';
    chatArea.style.display = 'none';
    agendaArea.style.display = 'none';
    metricsArea.style.display = 'none';
    document.getElementById('staffArea').style.display = 'none';
    if (document.getElementById('productsArea')) document.getElementById('productsArea').style.display = 'none';
    if (document.getElementById('botDataArea')) document.getElementById('botDataArea').style.display = 'none';
    if (document.getElementById('followUpsArea')) document.getElementById('followUpsArea').style.display = 'none';
    
    if (tab === 'chats') {
        if (currentUserData?.role === 'JUNIOR') return; // Bloqueado
        localStorage.setItem('activeTab', 'chats');
        navChats.classList.add('active');
        chatsSidebar.style.display = 'flex';
        chatArea.style.display = 'flex';
        
        if (window.innerWidth <= 768 && !currentUserId) {
            chatsSidebar.classList.add('open');
        }
    } else if (tab === 'agenda') {
        localStorage.setItem('activeTab', 'agenda');
        navAgenda.classList.add('active');
        agendaArea.style.display = 'flex';
        
        initCalendar();
        if (calendar) {
            setTimeout(() => {
                calendar.render();
            }, 50);
        }
    } else if (tab === 'metrics') {
        if (currentUserData?.role !== 'ADMIN') return;
        localStorage.setItem('activeTab', 'metrics');
        navMetrics.classList.add('active');
        metricsArea.style.display = 'flex';
        loadStats();
    } else if (tab === 'staff') {
        if (currentUserData?.role !== 'ADMIN') return;
        localStorage.setItem('activeTab', 'staff');
        document.getElementById('navStaff').classList.add('active');
        document.getElementById('staffArea').style.display = 'flex';
        document.getElementById('createUserForm').reset();
        loadStaff();
    } else if (tab === 'products') {
        if (currentUserData?.role !== 'ADMIN' && currentUserData?.role !== 'DIOS') return;
        localStorage.setItem('activeTab', 'products');
        document.getElementById('navProducts').classList.add('active');
        document.getElementById('productsArea').style.display = 'flex';
        loadProducts();
    } else if (tab === 'botData') {
        if (currentUserData?.role !== 'ADMIN' && currentUserData?.role !== 'DIOS') return;
        localStorage.setItem('activeTab', 'botData');
        document.getElementById('navBotData').classList.add('active');
        document.getElementById('botDataArea').style.display = 'flex';
        loadRepairs();
        loadPlanCanje();
        loadBusinessInfo();
    } else if (tab === 'followups') {
        if (currentUserData?.role !== 'ADMIN' && currentUserData?.role !== 'DIOS') return;
        localStorage.setItem('activeTab', 'followups');
        document.getElementById('navFollowUps').classList.add('active');
        document.getElementById('followUpsArea').style.display = 'flex';
        initFollowUpsForm();
        loadFollowUpConfig();
        loadFollowUps();
    }
}

async function loadStats() {
    try {
        const response = await fetch('/api/stats');
        const stats = await response.json();
        
        document.getElementById('statUsers').textContent = stats.totalUsers || 0;
        document.getElementById('statLeads').textContent = stats.totalLeads || 0;
        document.getElementById('statClients').textContent = stats.totalClients || 0;
        document.getElementById('statAppointments').textContent = stats.totalAppointments || 0;
        document.getElementById('statConversion').textContent = stats.conversionRate || "0%";
        document.getElementById('statIntent').textContent = stats.topIntent || "N/A";
        
        document.getElementById('statDropoffs').textContent = stats.dropoffsCount || 0;
        
        const faqList = document.getElementById('faqList');
        faqList.innerHTML = '';
        if (stats.topFaqs && stats.topFaqs.length > 0) {
            stats.topFaqs.forEach(faq => {
                faqList.innerHTML += `<li><span>${faq.question}</span> <span class="ranking-badge">${faq.count}</span></li>`;
            });
        } else {
            faqList.innerHTML = '<li><span style="color:var(--text-secondary)">No hay datos suficientes</span></li>';
        }

        const dropoffList = document.getElementById('dropoffList');
        dropoffList.innerHTML = '';
        if (stats.dropoffUsersList && stats.dropoffUsersList.length > 0) {
            stats.dropoffUsersList.forEach(u => {
                const displayName = u.name || u.phone;
                dropoffList.innerHTML += `
                <li style="cursor:pointer;" onclick="selectUserById('${u.id}')" title="Ir al chat">
                    <span><i class='bx bx-user'></i> ${displayName}</span>
                    <i class='bx bx-chevron-right' style="color:var(--accent)"></i>
                </li>`;
            });
        } else {
            dropoffList.innerHTML = '<li><span style="color:var(--text-secondary)">No hay abandonos recientes</span></li>';
        }
    } catch (error) {
        console.error('Error loading stats:', error);
    }
}

function selectUserById(id) {
    const user = allUsers.find(u => u.id === id);
    if (user) {
        switchTab('chats');
        selectUser(user);
    }
}

function openAppointmentModal(appointmentJson) {
    const appt = JSON.parse(decodeURIComponent(appointmentJson));
    document.getElementById('modalTitle').textContent = `Turno: ${appt.service}`;
    document.getElementById('modalDescription').innerHTML = `
        <p><strong>Fecha y Hora:</strong> ${new Date(appt.date).toLocaleString()}</p>
        <p><strong>Estado:</strong> ${appt.status}</p>
    `;
    document.getElementById('appointmentModal').style.display = 'flex';
}

function closeModal(id) {
    if (id) {
        document.getElementById(id).style.display = 'none';
    } else {
        document.getElementById('appointmentModal').style.display = 'none';
    }
}

// Phase 3: Broadcast & Summary
function openBroadcastModal() {
    document.getElementById('broadcastModal').style.display = 'flex';
    document.getElementById('broadcastMessage').value = '';
}

async function sendBroadcast() {
    const filter = document.getElementById('broadcastFilter').value;
    const message = document.getElementById('broadcastMessage').value.trim();
    if (!message) {
        alert("Por favor escribe un mensaje.");
        return;
    }
    
    let targets = [];
    if (filter === 'ALL') targets = allUsers.map(u => u.id);
    else targets = allUsers.filter(u => u.status === filter).map(u => u.id);
    
    if (targets.length === 0) {
        alert("No hay usuarios en esta categoría.");
        return;
    }
    
    const btn = document.getElementById('broadcastBtn');
    btn.textContent = 'Enviando...';
    btn.disabled = true;
    
    try {
        const res = await fetch('/api/broadcast', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message, userIds: targets })
        });
        const data = await res.json();
        alert(`Campaña enviada a ${data.sentCount} contactos.`);
        closeModal('broadcastModal');
        if (currentUserId && targets.includes(currentUserId)) {
            loadMessages(currentUserId, false); // Reload chat if open
        }
    } catch (e) {
        console.error(e);
        alert("Error enviando campaña.");
    } finally {
        btn.textContent = 'Enviar Mensaje';
        btn.disabled = false;
    }
}

async function summarizeCurrentChat() {
    if (!currentUserId) return;
    
    const modal = document.getElementById('summaryModal');
    const desc = document.getElementById('summaryDescription');
    modal.style.display = 'flex';
    desc.innerHTML = '<i class="bx bx-loader-circle bx-spin" style="font-size:2rem; color:var(--accent);"></i><br>Generando resumen con IA...';
    
    try {
        const res = await fetch(`/api/users/${currentUserId}/summary`);
        const data = await res.json();
        desc.innerHTML = data.summary.replace(/\n/g, '<br>');
    } catch (e) {
        console.error(e);
        desc.innerHTML = 'Hubo un error al generar el resumen.';
    }
}

// Calendar Init
async function initCalendar() {
    if (calendar) {
        calendar.refetchEvents();
        return;
    }
    
    const calendarEl = document.getElementById('calendar');
    calendar = new FullCalendar.Calendar(calendarEl, {
        initialView: 'dayGridMonth',
        timeZone: 'UTC',
        locale: 'es',
        customButtons: {
            btnToday: {
                text: 'Hoy',
                click: function() {
                    calendar.today();
                    calendar.changeView('timeGridDay');
                }
            }
        },
        headerToolbar: {
            left: 'prev,next btnToday',
            center: 'title',
            right: 'dayGridMonth,timeGridWeek,timeGridDay,listWeek'
        },
        buttonText: {
            today:    'Hoy',
            month:    'Mes',
            week:     'Semana',
            day:      'Día',
            list:     'Lista'
        },
        slotMinTime: "09:00:00",
        slotMaxTime: "19:00:00",
        allDaySlot: false,
        height: '100%',
        events: async function(info, successCallback, failureCallback) {
            try {
                const res = await fetch('/api/appointments');
                const appointments = await res.json();
                
                const events = appointments.map(app => {
                    const clientName = app.user.name || app.user.phone;
                    return {
                        id: app.id,
                        title: `${clientName} - ${app.reason}`,
                        start: app.date,
                        end: new Date(new Date(app.date).getTime() + 60 * 60 * 1000).toISOString(),
                        description: `
                            <div style="margin-bottom: 8px;"><strong><i class='bx bx-user'></i> Cliente:</strong> ${app.user.name || 'N/A'}</div>
                            <div style="margin-bottom: 8px;"><strong><i class='bx bx-phone'></i> Teléfono:</strong> ${app.user.phone}</div>
                            <div style="margin-bottom: 8px;"><strong><i class='bx bx-wrench'></i> Motivo:</strong> ${app.reason}</div>
                        `,
                    };
                });
                successCallback(events);
            } catch (error) {
                console.error("Error fetching appointments:", error);
                failureCallback(error);
            }
        },
        eventClick: function(info) {
            const modal = document.getElementById('appointmentModal');
            const descEl = document.getElementById('modalDescription');
            
            // Format the date forcing UTC so the exact hour requested is shown
            const dateStr = info.event.start.toLocaleDateString('es-AR', { timeZone: 'UTC', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
            const timeStr = info.event.start.toLocaleTimeString('es-AR', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit' });
            
            // Render nice formatted description
            descEl.innerHTML = `
                <div style="margin-bottom: 15px; font-size: 1.1rem; color: var(--accent);">
                    <strong><i class='bx bx-time-five'></i> Horario:</strong><br> 
                    <span style="text-transform: capitalize;">${dateStr}</span> a las ${timeStr}
                </div>
                <div>${info.event.extendedProps.description}</div>
            `;
            
            modal.style.display = 'flex';
        }
    });
    
    calendar.render();
}

// Removed duplicate closeModal
// Manual Messaging & Bot Toggle
async function toggleBotStatus() {
    if (!currentUserId) return;
    
    const toggle = document.getElementById('botToggle');
    const isPaused = !toggle.checked;
    const statusText = document.getElementById('botStatusText');
    
    statusText.textContent = isPaused ? 'Pausando...' : 'Activando...';
    
    try {
        const res = await fetch(`/api/users/${currentUserId}/toggle-bot`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ paused: isPaused })
        });
        const data = await res.json();
        
        if (data.success) {
            statusText.textContent = data.botPaused ? 'Bot Pausado' : 'Bot Activo';
            loadUsers(); // Refresh users list state in background
        }
    } catch (error) {
        console.error('Error toggling bot:', error);
        toggle.checked = !isPaused; // revert
        statusText.textContent = 'Error';
    }
}

async function sendManualMessage() {
    if (!currentUserId) return;
    
    const input = document.getElementById('manualMessageInput');
    const content = input.value.trim();
    if (!content) return;
    
    input.value = '';
    
    try {
        const res = await fetch(`/api/users/${currentUserId}/message`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ content })
        });
        const data = await res.json();
        
        if (data.success) {
            loadMessages(currentUserId, false); // Reload messages instantly
        }
    } catch (error) {
        console.error('Error sending manual message:', error);
    }
}

// Allow Enter key to send message
document.getElementById('manualMessageInput')?.addEventListener('keypress', function(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendManualMessage();
    }
});

// Start
init();

// Staff Management
async function loadStaff() {
    try {
        const res = await fetch('/api/auth/users');
        const users = await res.json();
        const grid = document.getElementById('staffGrid');
        grid.innerHTML = '';
        if (users.length === 0) {
            grid.innerHTML = '<div style="color:var(--text-secondary); grid-column: 1 / -1;">No hay usuarios registrados.</div>';
            return;
        }
        users.forEach(u => {
            const roleColor = u.role === 'ADMIN' ? '#ef4444' : u.role === 'DIOS' ? '#a855f7' : u.role === 'EXPERTO' ? '#3b82f6' : '#22c55e';
            const roleBg = u.role === 'ADMIN' ? 'rgba(239, 68, 68, 0.1)' : u.role === 'DIOS' ? 'rgba(168, 85, 247, 0.1)' : u.role === 'EXPERTO' ? 'rgba(59, 130, 246, 0.1)' : 'rgba(34, 197, 94, 0.1)';
            const roleDesc = u.role === 'ADMIN' ? 'Acceso Total a todo el sistema.' : u.role === 'DIOS' ? 'Todo excepto Gestión de Personal.' : u.role === 'EXPERTO' ? 'Agenda y Ver Chats.' : 'Solo Gestión de Agenda.';
            const displayName = u.name || 'Sin Nombre';
            const initial = displayName.charAt(0).toUpperCase();
            
            let firstName = '';
            let lastName = '';
            if (u.name) {
                const parts = u.name.split(' ');
                firstName = parts[0];
                lastName = parts.slice(1).join(' ');
            }

            grid.innerHTML += `
                <div class="glass-panel" style="flex: 1 1 250px; max-width: 400px; padding: 20px; display: flex; flex-direction: column; gap: 15px; position: relative;">
                    <div style="display: flex; width: 100%; justify-content: space-between; align-items: center;">
                        <div class="avatar-placeholder" style="margin: 0;">${initial}</div>
                        <span class="status-badge" style="background: ${roleBg}; color: ${roleColor}; margin: 0; cursor: help;" title="${roleDesc}">${u.role}</span>
                    </div>
                    <div>
                        <h3 style="color: var(--text-primary); font-size: 1.1rem; margin-bottom: 5px;">${displayName}</h3>
                        <p style="color: var(--text-secondary); font-size: 0.9rem;"><i class='bx bx-user'></i> @${u.username}</p>
                    </div>
                    <div style="display: flex; gap: 10px; width: 100%; margin-top: auto; border-top: 1px solid var(--border-color); padding-top: 15px;">
                        <button onclick="openEditUserModal('${u.id}', '${u.username}', '${u.role}', '${firstName}', '${lastName}')" class="btn-primary" style="flex: 1; padding: 8px; font-size: 0.9rem; display: flex; align-items: center; justify-content: center; gap: 5px;">
                            <i class='bx bx-edit'></i> Editar
                        </button>
                        <button onclick="deleteUser('${u.id}')" class="btn-primary" style="flex: 1; padding: 8px; font-size: 0.9rem; background: linear-gradient(135deg, #ef4444, #b91c1c); display: flex; align-items: center; justify-content: center; gap: 5px;">
                            <i class='bx bx-trash'></i> Eliminar
                        </button>
                    </div>
                </div>
            `;
        });
    } catch (e) {
        console.error(e);
    }
}

function openEditUserModal(id, username, role, firstName = '', lastName = '') {
    document.getElementById('editUserId').value = id;
    document.getElementById('editUsername').value = username;
    document.getElementById('editFirstName').value = firstName;
    document.getElementById('editLastName').value = lastName;
    document.getElementById('editPassword').value = '';
    document.getElementById('editRole').value = role;
    document.getElementById('editUserModal').style.display = 'flex';
}

function closeEditUserModal() {
    document.getElementById('editUserModal').style.display = 'none';
}

async function submitEditUser(e) {
    e.preventDefault();
    const id = document.getElementById('editUserId').value;
    const username = document.getElementById('editUsername').value;
    const firstName = document.getElementById('editFirstName').value.trim();
    const lastName = document.getElementById('editLastName').value.trim();
    const name = `${firstName} ${lastName}`.trim();
    const password = document.getElementById('editPassword').value;
    const role = document.getElementById('editRole').value;
    
    try {
        const body = { username, role, name };
        if (password) body.password = password;
        
        const res = await fetch(`/api/auth/users/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        const data = await res.json();
        
        if (data.success) {
            closeEditUserModal();
            loadStaff();
            alert("Usuario actualizado correctamente.");
        } else {
            alert(data.error || "Error al actualizar");
        }
    } catch (err) {
        alert("Error de conexión");
    }
}

async function createUser(e) {
    e.preventDefault();
    const username = document.getElementById('newUsername').value;
    const firstName = document.getElementById('newFirstName').value.trim();
    const lastName = document.getElementById('newLastName').value.trim();
    const name = `${firstName} ${lastName}`.trim();
    const password = document.getElementById('newPassword').value;
    const role = document.getElementById('newRole').value;
    
    try {
        const res = await fetch('/api/auth/users', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, name, password, role })
        });
        const data = await res.json();
        if (data.success) {
            document.getElementById('createUserForm').reset();
            loadStaff();
            alert("Empleado creado con éxito");
        } else {
            alert(data.error || "Error al crear");
        }
    } catch (e) {
        alert("Error de conexión");
    }
}

async function deleteUser(id) {
    if (!confirm("¿Seguro que deseas eliminar este usuario?")) return;
    try {
        await fetch(`/api/auth/users/${id}`, { method: 'DELETE' });
        loadStaff();
    } catch (e) {
        alert("Error al eliminar");
    }
}

// ==========================================
// PRODUCTS LOGIC
// ==========================================

async function loadProducts() {
    try {
        const response = await fetch('/api/products');
        const products = await response.json();
        
        window.allProducts = products;
        
        const container = document.getElementById('productsTableBody');
        container.innerHTML = '';
        
        if (products.length === 0) {
            container.innerHTML = '<tr><td colspan="6" style="text-align: center; color: var(--text-secondary); padding: 20px;">No hay productos cargados.</td></tr>';
            return;
        }
        
        products.forEach(p => {
            const tr = document.createElement('tr');
            tr.className = 'product-row';
            const imgHtml = p.imageUrl
                ? `<img src="${p.imageUrl}" alt="${p.name}" style="width: 50px; height: 50px; object-fit: cover; border-radius: 4px;">`
                : `<div style="width: 50px; height: 50px; border-radius: 4px; background: rgba(255,255,255,0.05); display: flex; align-items: center; justify-content: center; color: var(--text-secondary);"><i class='bx bx-package' style="font-size: 1.4rem;"></i></div>`;
            tr.innerHTML = `
                <td>
                    ${imgHtml}
                </td>
                <td class="product-name-cell" style="font-weight: bold; color: var(--accent);">${p.name}</td>
                <td class="product-desc-cell" style="max-width: 200px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${p.description}">${p.description}</td>
                <td>$${p.price}</td>
                <td style="color: ${p.isPublished ? 'var(--accent)' : 'var(--text-secondary)'};">
                    <i class='bx ${p.isPublished ? 'bx-check-circle' : 'bx-time'}'></i>
                    ${p.isPublished ? 'Publicado' : 'No publicado'}
                </td>
                <td style="text-align: right; white-space: nowrap;">
                    <button class="icon-btn edit-btn" onclick="openEditProductModal('${p.id}')" title="Editar Producto" style="background: none; border: none; cursor: pointer; font-size: 1.2rem; padding: 5px;">
                        <i class='bx bx-pencil' style="color: var(--accent);"></i>
                    </button>
                    <div class="dropdown-wrapper" style="display: inline-block; position: relative;">
                        <button class="icon-btn ig-btn" onclick="toggleIgDropdown('${p.id}')" title="Publicar" style="background: none; border: none; cursor: pointer; font-size: 1.2rem; padding: 5px;">
                            <i class='bx bxl-instagram' style="color: #E1306C;"></i>
                        </button>
                        <div class="ig-dropdown" id="ig-dropdown-${p.id}" style="right: 0; left: auto; transform: none; top: 100%; margin-top: 5px; z-index: 100;">
                            <button onclick="publishProductWrapper('${p.id}', false)"><i class='bx bx-grid-alt'></i> Feed</button>
                            <button onclick="publishProductWrapper('${p.id}', true)"><i class='bx bxs-camera'></i> Historia</button>
                            <button onclick="publishProductWrapper('${p.id}', 'ambos')"><i class='bx bx-layer'></i> Ambos</button>
                        </div>
                    </div>
                    <button class="icon-btn delete-btn" onclick="deleteProduct('${p.id}')" title="Eliminar Producto" style="background: none; border: none; cursor: pointer; font-size: 1.2rem; padding: 5px;">
                        <i class='bx bx-trash' style="color: #ef4444;"></i>
                    </button>
                </td>
            `;
            container.appendChild(tr);
        });
    } catch (error) {
        console.error('Error loading products:', error);
    }
}
function toggleIgDropdown(id) {
    // Cerrar los demás primero
    document.querySelectorAll('.ig-dropdown').forEach(d => {
        if (d.id !== `ig-dropdown-${id}`) d.classList.remove('show');
    });
    
    const dropdown = document.getElementById(`ig-dropdown-${id}`);
    if (dropdown) {
        dropdown.classList.toggle('show');
    }
}

// Cerrar dropdowns de IG al hacer clic fuera
document.addEventListener('click', function(event) {
    if (!event.target.closest('.dropdown-wrapper')) {
        document.querySelectorAll('.ig-dropdown.show').forEach(d => {
            d.classList.remove('show');
        });
    }
});

async function publishProductWrapper(id, type) {
    // Ocultar dropdown
    const dropdown = document.getElementById(`ig-dropdown-${id}`);
    if (dropdown) dropdown.classList.remove('show');

    if (type === 'ambos') {
        if (!confirm("¿Deseas publicar este producto en tu Historia y en tu Feed de Instagram?")) return;
        await publishProduct(id, false, true); // silent
        await publishProduct(id, true, false); // alert
    } else {
        await publishProduct(id, type, false);
    }
}

async function processImageToSquare(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                const TARGET_SIZE = 1080;
                canvas.width = TARGET_SIZE;
                canvas.height = TARGET_SIZE;
                
                const ctx = canvas.getContext('2d');
                // Fill background with white
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, TARGET_SIZE, TARGET_SIZE);
                
                // Calculate dimensions to maintain aspect ratio
                let drawWidth = TARGET_SIZE;
                let drawHeight = TARGET_SIZE;
                let offsetX = 0;
                let offsetY = 0;
                
                if (img.width > img.height) {
                    drawHeight = (img.height / img.width) * TARGET_SIZE;
                    offsetY = (TARGET_SIZE - drawHeight) / 2;
                } else {
                    drawWidth = (img.width / img.height) * TARGET_SIZE;
                    offsetX = (TARGET_SIZE - drawWidth) / 2;
                }
                
                ctx.drawImage(img, offsetX, offsetY, drawWidth, drawHeight);
                
                canvas.toBlob((blob) => {
                    if (blob) {
                        resolve(blob);
                    } else {
                        reject(new Error("Canvas toBlob failed"));
                    }
                }, 'image/jpeg', 0.9);
            };
            img.onerror = () => reject(new Error("Image load failed"));
            img.src = e.target.result;
        };
        reader.onerror = () => reject(new Error("FileReader failed"));
        reader.readAsDataURL(file);
    });
}

async function createProduct(e) {
    e.preventDefault();
    
    const name = document.getElementById('prodName').value;
    const desc = document.getElementById('prodDesc').value;
    const price = document.getElementById('prodPrice').value;
    const imageFile = document.getElementById('prodImage').files[0];
    
    const formData = new FormData();
    formData.append('name', name);
    formData.append('description', desc);
    formData.append('price', price);

    if (imageFile) {
        // Procesa la imagen a formato cuadrado 1:1 para evitar errores de Instagram
        let processedBlob;
        try {
            processedBlob = await processImageToSquare(imageFile);
            formData.append('image', processedBlob, imageFile.name.replace(/\.[^/.]+$/, "") + ".jpg");
        } catch (err) {
            console.error("Error processing image:", err);
            alert("Error al procesar la imagen");
            return;
        }
    }
    
    try {
        const res = await fetch('/api/products', {
            method: 'POST',
            body: formData
        });
        
        if (res.ok) {
            document.getElementById('createProductForm').reset();
            closeCreateProductModal();
            alert("Producto guardado correctamente");
            loadProducts();
        } else {
            const data = await res.json();
            alert("Error: " + (data.error || "No se pudo guardar"));
        }
    } catch (err) {
        console.error(err);
        alert("Error de red");
    }
}

function openCreateProductModal() {
    document.getElementById('createProductModal').style.display = 'flex';
}

function closeCreateProductModal() {
    document.getElementById('createProductModal').style.display = 'none';
}
async function publishProduct(id, isStory, silent = false) {
    if (!silent && !confirm(`¿Deseas publicar este producto en tu ${isStory ? 'Historia' : 'Feed'} de Instagram?`)) return;
    
    try {
        const res = await fetch(`/api/products/${id}/publish`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ isStory })
        });
        const data = await res.json();
        
        if (res.ok) {
            if (!silent) alert(data.message || "Publicado con éxito");
            loadProducts(); // refresh to show "Publicado"
        } else {
            if (!silent) alert("Error: " + (data.error || "No se pudo publicar"));
        }
    } catch (err) {
        console.error(err);
        if (!silent) alert("Error de red al publicar");
    }
}

async function deleteProduct(id) {
    if (!confirm("¿Seguro que deseas eliminar este producto?")) return;
    
    try {
        const res = await fetch(`/api/products/${id}`, { method: 'DELETE' });
        if (res.ok) {
            loadProducts();
        } else {
            alert("Error al eliminar producto");
        }
    } catch (e) {
        alert("Error de red");
    }
}

function filterProducts() {
    const query = document.getElementById('productSearch').value.toLowerCase();
    const rows = document.querySelectorAll('.product-row');
    rows.forEach(row => {
        const name = row.querySelector('.product-name-cell').innerText.toLowerCase();
        const desc = row.querySelector('.product-desc-cell').innerText.toLowerCase();
        if (name.includes(query) || desc.includes(query)) {
            row.style.display = '';
        } else {
            row.style.display = 'none';
        }
    });
}

function openEditProductModal(id) {
    const product = window.allProducts.find(p => p.id === id);
    if (!product) return;
    
    document.getElementById('editProdId').value = product.id;
    document.getElementById('editProdName').value = product.name;
    document.getElementById('editProdDesc').value = product.description;
    document.getElementById('editProdPrice').value = product.price;
    document.getElementById('editProdImage').value = ''; // Reset file input
    
    document.getElementById('editProductModal').style.display = 'flex';
}

function closeEditProductModal() {
    document.getElementById('editProductModal').style.display = 'none';
}

async function submitEditProduct(e) {
    e.preventDefault();
    
    const id = document.getElementById('editProdId').value;
    const name = document.getElementById('editProdName').value;
    const desc = document.getElementById('editProdDesc').value;
    const price = document.getElementById('editProdPrice').value;
    const imageFile = document.getElementById('editProdImage').files[0];
    
    const formData = new FormData();
    formData.append('name', name);
    formData.append('description', desc);
    formData.append('price', price);
    
    if (imageFile) {
        let processedBlob;
        try {
            processedBlob = await processImageToSquare(imageFile);
            formData.append('image', processedBlob, imageFile.name.replace(/\.[^/.]+$/, "") + ".jpg");
        } catch (err) {
            console.error("Error processing image:", err);
            alert("Error al procesar la imagen para Instagram");
            return;
        }
    }
    
    try {
        const res = await fetch('/api/products/' + id, {
            method: 'PUT',
            body: formData
        });
        
        if (res.ok) {
            closeEditProductModal();
            alert("Producto actualizado correctamente");
            loadProducts();
        } else {
            const data = await res.json();
            alert("Error: " + (data.error || "No se pudo actualizar"));
        }
    } catch (err) {
        console.error(err);
        alert("Error de red");
    }
}

// ==========================================
// BOT DATA: REPARACIONES, PLAN CANJE, INFO DEL NEGOCIO
// ==========================================

window.allRepairs = [];
window.allPlanCanje = [];
window.allBusinessInfo = [];

function switchBotSubTab(subTab) {
    const subRepairs = document.getElementById('botSubRepairs');
    const subCanje = document.getElementById('botSubCanje');
    const subInfo = document.getElementById('botSubInfo');

    const btnRepairs = document.getElementById('subTabRepairsBtn');
    const btnCanje = document.getElementById('subTabCanjeBtn');
    const btnInfo = document.getElementById('subTabInfoBtn');

    const inactiveStyle = 'background: var(--bg-surface); border: 1px solid var(--border-color); color: var(--text-primary);';
    const activeStyle = 'background: linear-gradient(135deg, var(--accent), #3b82f6); border: none; color: white;';

    subRepairs.style.display = 'none';
    subCanje.style.display = 'none';
    subInfo.style.display = 'none';

    btnRepairs.style.cssText = 'margin: 0; ' + inactiveStyle;
    btnCanje.style.cssText = 'margin: 0; ' + inactiveStyle;
    btnInfo.style.cssText = 'margin: 0; ' + inactiveStyle;

    if (subTab === 'repairs') {
        subRepairs.style.display = 'flex';
        btnRepairs.style.cssText = 'margin: 0; ' + activeStyle;
    } else if (subTab === 'canje') {
        subCanje.style.display = 'flex';
        btnCanje.style.cssText = 'margin: 0; ' + activeStyle;
    } else if (subTab === 'info') {
        subInfo.style.display = 'flex';
        btnInfo.style.cssText = 'margin: 0; ' + activeStyle;
    }
}

function formatPriceBadge(price) {
    const str = String(price || '').trim();
    if (!str) return '-';
    if (str.startsWith('$') || /usd|u\$s|pesos|consultar/i.test(str)) return str;
    return '$' + str;
}

// --- REPARACIONES ---

async function loadRepairs() {
    try {
        const res = await fetch('/api/repairs');
        if (!res.ok) return;
        const repairs = await res.json();
        window.allRepairs = repairs;

        const countBadge = document.getElementById('repairsCountBadge');
        if (countBadge) countBadge.textContent = repairs.length;

        // Autocomplete de modelos existentes
        const modelsList = document.getElementById('modelsList');
        if (modelsList) {
            const uniqueModels = [...new Set(repairs.map(r => r.model))];
            modelsList.innerHTML = uniqueModels.map(m => `<option value="${m.replace(/"/g, '&quot;')}"></option>`).join('');
        }

        const tbody = document.getElementById('repairsTableBody');
        tbody.innerHTML = '';

        if (repairs.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7" style="text-align: center; color: var(--text-secondary); padding: 20px;">No hay reparaciones cargadas todavía. Usa el formulario de arriba para cargar la primera.</td></tr>';
            return;
        }

        repairs.forEach(r => {
            const tr = document.createElement('tr');
            tr.className = 'repair-row';
            tr.dataset.search = `${r.model} ${r.part} ${r.quality} ${r.notes || ''}`.toLowerCase();
            tr.innerHTML = `
                <td style="font-weight: 600; color: var(--text-primary);">${r.model}</td>
                <td><span class="status-badge" style="background: rgba(6, 182, 212, 0.12); color: var(--accent);">${r.part}</span></td>
                <td><span class="status-badge" style="background: rgba(168, 85, 247, 0.12); color: #c084fc;">${r.quality}</span></td>
                <td style="font-weight: 700; color: #22c55e;">${formatPriceBadge(r.price)}</td>
                <td><i class='bx bx-time-five' style="color: var(--text-secondary);"></i> ${r.estimatedTime}</td>
                <td style="color: var(--text-secondary); font-size: 0.9rem;">${r.notes || '-'}</td>
                <td style="text-align: right; white-space: nowrap;">
                    <button class="icon-btn" onclick="prefillRepairVariant('${r.id}')" title="Agregar otra calidad para este mismo Modelo y Parte" style="background: none; border: none; cursor: pointer; font-size: 1.2rem; padding: 5px;">
                        <i class='bx bx-layer-plus' style="color: #22c55e;"></i>
                    </button>
                    <button class="icon-btn" onclick="openEditRepairModal('${r.id}')" title="Editar Reparación" style="background: none; border: none; cursor: pointer; font-size: 1.2rem; padding: 5px;">
                        <i class='bx bx-pencil' style="color: var(--accent);"></i>
                    </button>
                    <button class="icon-btn" onclick="deleteRepair('${r.id}')" title="Eliminar Reparación" style="background: none; border: none; cursor: pointer; font-size: 1.2rem; padding: 5px;">
                        <i class='bx bx-trash' style="color: #ef4444;"></i>
                    </button>
                </td>
            `;
            tbody.appendChild(tr);
        });

        filterRepairs();
    } catch (error) {
        console.error('Error loading repairs:', error);
    }
}

async function createRepair(e, keepModelAndPart = false) {
    if (e) e.preventDefault();

    const model = document.getElementById('repModel').value.trim();
    const part = document.getElementById('repPart').value.trim();
    const quality = document.getElementById('repQuality').value.trim();
    const price = document.getElementById('repPrice').value.trim();
    const estimatedTime = document.getElementById('repTime').value.trim();
    const notes = document.getElementById('repNotes').value.trim();

    if (!model || !part || !quality || !price || !estimatedTime) {
        alert("Por favor completa Modelo, Parte a reparar, Calidad, Precio y Tiempo de demora.");
        return;
    }

    try {
        const res = await fetch('/api/repairs', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model, part, quality, price, estimatedTime, notes })
        });

        if (res.ok) {
            if (keepModelAndPart) {
                document.getElementById('repQuality').value = '';
                document.getElementById('repPrice').value = '';
                document.getElementById('repQuality').focus();
            } else {
                document.getElementById('createRepairForm').reset();
                document.getElementById('repModel').focus();
            }
            await loadRepairs();
        } else {
            const data = await res.json();
            alert("Error: " + (data.error || "No se pudo guardar la reparación"));
        }
    } catch (err) {
        console.error(err);
        alert("Error de conexión al guardar reparación");
    }
}

function prefillRepairVariant(id) {
    const rep = window.allRepairs.find(r => r.id === id);
    if (!rep) return;

    document.getElementById('repModel').value = rep.model;
    document.getElementById('repPart').value = rep.part;
    document.getElementById('repTime').value = rep.estimatedTime;
    document.getElementById('repNotes').value = rep.notes || '';
    document.getElementById('repQuality').value = '';
    document.getElementById('repPrice').value = '';

    const formEl = document.getElementById('createRepairForm');
    formEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => document.getElementById('repQuality').focus(), 200);
}

function openEditRepairModal(id) {
    const rep = window.allRepairs.find(r => r.id === id);
    if (!rep) return;

    document.getElementById('editRepId').value = rep.id;
    document.getElementById('editRepModel').value = rep.model;
    document.getElementById('editRepPart').value = rep.part;
    document.getElementById('editRepQuality').value = rep.quality;
    document.getElementById('editRepPrice').value = rep.price;
    document.getElementById('editRepTime').value = rep.estimatedTime;
    document.getElementById('editRepNotes').value = rep.notes || '';

    document.getElementById('editRepairModal').style.display = 'flex';
}

async function submitEditRepair(e) {
    e.preventDefault();
    const id = document.getElementById('editRepId').value;
    const model = document.getElementById('editRepModel').value.trim();
    const part = document.getElementById('editRepPart').value.trim();
    const quality = document.getElementById('editRepQuality').value.trim();
    const price = document.getElementById('editRepPrice').value.trim();
    const estimatedTime = document.getElementById('editRepTime').value.trim();
    const notes = document.getElementById('editRepNotes').value.trim();

    try {
        const res = await fetch('/api/repairs/' + id, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model, part, quality, price, estimatedTime, notes })
        });
        if (res.ok) {
            closeModal('editRepairModal');
            loadRepairs();
        } else {
            const data = await res.json();
            alert("Error: " + (data.error || "No se pudo actualizar"));
        }
    } catch (err) {
        alert("Error de red");
    }
}

async function deleteRepair(id) {
    if (!confirm("¿Seguro que deseas eliminar esta reparación?")) return;
    try {
        const res = await fetch('/api/repairs/' + id, { method: 'DELETE' });
        if (res.ok) loadRepairs();
    } catch (e) {
        alert("Error al eliminar reparación");
    }
}

function filterRepairs() {
    const input = document.getElementById('repairSearch');
    if (!input) return;
    const query = input.value.toLowerCase().trim();
    const rows = document.querySelectorAll('.repair-row');
    rows.forEach(row => {
        if (!query || row.dataset.search.includes(query)) {
            row.style.display = '';
        } else {
            row.style.display = 'none';
        }
    });
}

// --- PLAN CANJE ---

async function loadPlanCanje() {
    try {
        const res = await fetch('/api/plan-canje');
        if (!res.ok) return;
        const items = await res.json();
        window.allPlanCanje = items;

        const tbody = document.getElementById('canjeTableBody');
        tbody.innerHTML = '';

        if (items.length === 0) {
            tbody.innerHTML = '<tr><td colspan="5" style="text-align: center; color: var(--text-secondary); padding: 20px;">No hay equipos en Plan Canje cargados.</td></tr>';
            return;
        }

        items.forEach(c => {
            const tr = document.createElement('tr');
            tr.className = 'canje-row';
            tr.dataset.search = `${c.model} ${c.condition} ${c.notes || ''}`.toLowerCase();
            tr.innerHTML = `
                <td style="font-weight: 600; color: var(--text-primary);">${c.model}</td>
                <td>${c.condition}</td>
                <td style="font-weight: 700; color: #22c55e;">${formatPriceBadge(c.price)}</td>
                <td style="color: var(--text-secondary);">${c.notes || '-'}</td>
                <td style="text-align: right; white-space: nowrap;">
                    <button class="icon-btn" onclick="openEditCanjeModal('${c.id}')" title="Editar" style="background: none; border: none; cursor: pointer; font-size: 1.2rem; padding: 5px;">
                        <i class='bx bx-pencil' style="color: var(--accent);"></i>
                    </button>
                    <button class="icon-btn" onclick="deletePlanCanje('${c.id}')" title="Eliminar" style="background: none; border: none; cursor: pointer; font-size: 1.2rem; padding: 5px;">
                        <i class='bx bx-trash' style="color: #ef4444;"></i>
                    </button>
                </td>
            `;
            tbody.appendChild(tr);
        });

        filterPlanCanje();
    } catch (error) {
        console.error('Error loading plan canje:', error);
    }
}

async function createPlanCanje(e) {
    e.preventDefault();
    const model = document.getElementById('canjeModel').value.trim();
    const condition = document.getElementById('canjeCondition').value.trim();
    const price = document.getElementById('canjePrice').value.trim();
    const notes = document.getElementById('canjeNotes').value.trim();

    try {
        const res = await fetch('/api/plan-canje', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model, condition, price, notes })
        });
        if (res.ok) {
            document.getElementById('createCanjeForm').reset();
            loadPlanCanje();
        } else {
            const data = await res.json();
            alert("Error: " + (data.error || "No se pudo guardar"));
        }
    } catch (err) {
        alert("Error de red");
    }
}

function openEditCanjeModal(id) {
    const item = window.allPlanCanje.find(c => c.id === id);
    if (!item) return;

    document.getElementById('editCanjeId').value = item.id;
    document.getElementById('editCanjeModel').value = item.model;
    document.getElementById('editCanjeCondition').value = item.condition;
    document.getElementById('editCanjePrice').value = item.price;
    document.getElementById('editCanjeNotes').value = item.notes || '';

    document.getElementById('editCanjeModal').style.display = 'flex';
}

async function submitEditCanje(e) {
    e.preventDefault();
    const id = document.getElementById('editCanjeId').value;
    const model = document.getElementById('editCanjeModel').value.trim();
    const condition = document.getElementById('editCanjeCondition').value.trim();
    const price = document.getElementById('editCanjePrice').value.trim();
    const notes = document.getElementById('editCanjeNotes').value.trim();

    try {
        const res = await fetch('/api/plan-canje/' + id, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model, condition, price, notes })
        });
        if (res.ok) {
            closeModal('editCanjeModal');
            loadPlanCanje();
        } else {
            const data = await res.json();
            alert("Error: " + (data.error || "No se pudo actualizar"));
        }
    } catch (err) {
        alert("Error de red");
    }
}

async function deletePlanCanje(id) {
    if (!confirm("¿Seguro que deseas eliminar este equipo de Plan Canje?")) return;
    try {
        const res = await fetch('/api/plan-canje/' + id, { method: 'DELETE' });
        if (res.ok) loadPlanCanje();
    } catch (e) {
        alert("Error al eliminar");
    }
}

function filterPlanCanje() {
    const input = document.getElementById('canjeSearch');
    if (!input) return;
    const query = input.value.toLowerCase().trim();
    const rows = document.querySelectorAll('.canje-row');
    rows.forEach(row => {
        if (!query || row.dataset.search.includes(query)) {
            row.style.display = '';
        } else {
            row.style.display = 'none';
        }
    });
}

// --- INFO DEL NEGOCIO ---

async function loadBusinessInfo() {
    try {
        const res = await fetch('/api/business-info');
        if (!res.ok) return;
        const info = await res.json();
        window.allBusinessInfo = info;

        const tbody = document.getElementById('infoTableBody');
        tbody.innerHTML = '';

        if (info.length === 0) {
            tbody.innerHTML = '<tr><td colspan="3" style="text-align: center; color: var(--text-secondary); padding: 20px;">No hay información del negocio cargada aún (ej: Horarios, Dirección, Medios de pago).</td></tr>';
            return;
        }

        info.forEach(item => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td style="font-weight: 600; color: var(--accent);">${item.key}</td>
                <td style="white-space: pre-wrap;">${item.value}</td>
                <td style="text-align: right; white-space: nowrap;">
                    <button class="icon-btn" onclick="openEditInfoModal('${item.id}')" title="Editar" style="background: none; border: none; cursor: pointer; font-size: 1.2rem; padding: 5px;">
                        <i class='bx bx-pencil' style="color: var(--accent);"></i>
                    </button>
                    <button class="icon-btn" onclick="deleteBusinessInfo('${item.id}')" title="Eliminar" style="background: none; border: none; cursor: pointer; font-size: 1.2rem; padding: 5px;">
                        <i class='bx bx-trash' style="color: #ef4444;"></i>
                    </button>
                </td>
            `;
            tbody.appendChild(tr);
        });
    } catch (error) {
        console.error('Error loading business info:', error);
    }
}

async function createBusinessInfo(e) {
    e.preventDefault();
    const key = document.getElementById('infoKey').value.trim();
    const value = document.getElementById('infoValue').value.trim();

    try {
        const res = await fetch('/api/business-info', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ key, value })
        });
        if (res.ok) {
            document.getElementById('createInfoForm').reset();
            loadBusinessInfo();
        } else {
            const data = await res.json();
            alert("Error: " + (data.error || "No se pudo guardar"));
        }
    } catch (err) {
        alert("Error de red");
    }
}

function openEditInfoModal(id) {
    const item = window.allBusinessInfo.find(i => i.id === id);
    if (!item) return;

    document.getElementById('editInfoId').value = item.id;
    document.getElementById('editInfoKey').value = item.key;
    document.getElementById('editInfoValue').value = item.value;

    document.getElementById('editInfoModal').style.display = 'flex';
}

async function submitEditInfo(e) {
    e.preventDefault();
    const id = document.getElementById('editInfoId').value;
    const key = document.getElementById('editInfoKey').value.trim();
    const value = document.getElementById('editInfoValue').value.trim();

    try {
        const res = await fetch('/api/business-info/' + id, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ key, value })
        });
        if (res.ok) {
            closeModal('editInfoModal');
            loadBusinessInfo();
        } else {
            const data = await res.json();
            alert("Error: " + (data.error || "No se pudo actualizar"));
        }
    } catch (err) {
        alert("Error de red");
    }
}

async function deleteBusinessInfo(id) {
    if (!confirm("¿Seguro que deseas eliminar este dato del negocio?")) return;
    try {
        const res = await fetch('/api/business-info/' + id, { method: 'DELETE' });
        if (res.ok) loadBusinessInfo();
    } catch (e) {
        alert("Error al eliminar");
    }
}


// ==========================================
// SEGUIMIENTO POST VENTA / POST REPARACIÓN
// ==========================================
window.allFollowUps = [];

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function todayIsoDate() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function initFollowUpsForm() {
    const dateInput = document.getElementById('fuDate');
    if (dateInput && !dateInput.value) dateInput.value = todayIsoDate();
}

async function loadFollowUpConfig() {
    try {
        const res = await fetch('/api/followups/config');
        if (!res.ok) return;
        const cfg = await res.json();
        const missing = cfg.steps.filter(s => !s.template);
        const box = document.getElementById('followUpConfigWarning');
        if (!box) return;
        if (missing.length === 0) {
            box.style.display = 'none';
            return;
        }
        box.style.display = 'block';
        box.innerHTML = `<strong><i class='bx bx-error'></i> Faltan plantillas de WhatsApp.</strong> Sin plantilla aprobada por Meta solo se le puede escribir a clientes que hablaron en las últimas 24 hs, así que esos envíos van a figurar como fallidos. Faltan en el .env: ${missing.map(m => `<code>${escapeHtml(m.envVar)}</code>`).join(', ')}.`;
    } catch (err) {
        console.error('Error loading follow-up config:', err);
    }
}

async function loadFollowUps() {
    try {
        const res = await fetch('/api/followups');
        if (!res.ok) return;
        window.allFollowUps = await res.json();
        renderFollowUps();
    } catch (err) {
        console.error('Error loading follow-ups:', err);
    }
}

const FU_STATUS_STYLE = {
    ACTIVO: { label: 'Activo', bg: 'rgba(6, 182, 212, 0.12)', color: 'var(--accent)' },
    RESPONDIDO: { label: 'Respondió OK', bg: 'rgba(34, 197, 94, 0.12)', color: '#22c55e' },
    PROBLEMA: { label: 'Con problema', bg: 'rgba(239, 68, 68, 0.15)', color: '#ef4444' },
    CERRADO: { label: 'Cerrado', bg: 'rgba(148, 163, 184, 0.15)', color: '#94a3b8' },
    CANCELADO: { label: 'Cancelado', bg: 'rgba(148, 163, 184, 0.15)', color: '#94a3b8' },
};

const FU_STEP_STYLE = {
    PENDIENTE: { icon: 'bx-time-five', color: 'var(--text-secondary)' },
    ENVIADO: { icon: 'bx-check-double', color: '#22c55e' },
    FALLIDO: { icon: 'bx-error-circle', color: '#ef4444' },
    CANCELADO: { icon: 'bx-block', color: '#94a3b8' },
};

function formatFuDate(value, withTime = false) {
    if (!value) return '-';
    const opts = withTime
        ? { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' }
        : { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Argentina/Buenos_Aires' };
    return new Date(value).toLocaleString('es-AR', opts);
}

function renderFollowUps() {
    const tbody = document.getElementById('followUpsTableBody');
    if (!tbody) return;
    const filter = document.getElementById('fuFilter')?.value || 'ALL';
    const canEdit = currentUserData?.role === 'ADMIN' || currentUserData?.role === 'DIOS';

    let list = window.allFollowUps || [];
    if (filter === 'FALLIDO') {
        list = list.filter(f => f.steps.some(s => s.status === 'FALLIDO'));
    } else if (filter === 'CERRADO') {
        list = list.filter(f => f.status === 'CERRADO' || f.status === 'CANCELADO');
    } else if (filter !== 'ALL') {
        list = list.filter(f => f.status === filter);
    }

    document.getElementById('followUpsCount').textContent = list.length;

    if (list.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" style="text-align: center; color: var(--text-secondary); padding: 20px;">No hay seguimientos para mostrar.</td></tr>';
        return;
    }

    tbody.innerHTML = list.map(f => {
        const st = FU_STATUS_STYLE[f.status] || FU_STATUS_STYLE.ACTIVO;
        const steps = f.steps.map(s => {
            const ss = FU_STEP_STYLE[s.status] || FU_STEP_STYLE.PENDIENTE;
            const when = s.status === 'ENVIADO' ? `enviado ${formatFuDate(s.sentAt, true)}` : `${s.status.toLowerCase()} · ${formatFuDate(s.scheduledAt, true)}`;
            const title = `Día ${s.dayOffset}: ${when}${s.error ? ' · ' + s.error : ''}`;
            return `<span title="${escapeHtml(title)}" style="display: inline-flex; align-items: center; gap: 3px; margin-right: 8px; color: ${ss.color}; white-space: nowrap;"><i class='bx ${ss.icon}'></i> Día ${s.dayOffset}</span>`;
        }).join('');
        const hasFailed = f.steps.some(s => s.status === 'FALLIDO');
        const isOpen = f.status !== 'CERRADO' && f.status !== 'CANCELADO';
        const clientName = f.user?.name ? escapeHtml(f.user.name) : '<span style="color: var(--text-secondary);">Sin nombre</span>';
        const actions = [
            `<button class="icon-btn" onclick="openFollowUpChat('${f.userId}')" title="Abrir chat" style="background: none; border: none; cursor: pointer; font-size: 1.2rem; padding: 5px;"><i class='bx bx-message-rounded-dots' style="color: var(--accent);"></i></button>`,
        ];
        if (canEdit) actions.push(`<button class="icon-btn" onclick="sendFollowUpNow('${f.id}')" title="Enviar ahora (prueba manual, sin esperar fecha ni horario)" style="background: none; border: none; cursor: pointer; font-size: 1.2rem; padding: 5px;"><i class='bx bx-send' style="color: #a855f7;"></i></button>`);
        if (canEdit && hasFailed) actions.push(`<button class="icon-btn" onclick="retryFollowUp('${f.id}')" title="Reintentar envíos fallidos" style="background: none; border: none; cursor: pointer; font-size: 1.2rem; padding: 5px;"><i class='bx bx-revision' style="color: #eab308;"></i></button>`);
        if (canEdit && f.status === 'PROBLEMA') actions.push(`<button class="icon-btn" onclick="setFollowUpStatus('${f.id}', 'ACTIVO')" title="Problema resuelto: seguir con los envíos programados" style="background: none; border: none; cursor: pointer; font-size: 1.2rem; padding: 5px;"><i class='bx bx-check-circle' style="color: #22c55e;"></i></button>`);
        if (canEdit && isOpen) actions.push(`<button class="icon-btn" onclick="setFollowUpStatus('${f.id}', 'CANCELADO')" title="Cancelar envíos pendientes" style="background: none; border: none; cursor: pointer; font-size: 1.2rem; padding: 5px;"><i class='bx bx-block' style="color: #94a3b8;"></i></button>`);
        if (canEdit) actions.push(`<button class="icon-btn" onclick="deleteFollowUp('${f.id}')" title="Eliminar" style="background: none; border: none; cursor: pointer; font-size: 1.2rem; padding: 5px;"><i class='bx bx-trash' style="color: #ef4444;"></i></button>`);

        return `
            <tr>
                <td><div style="font-weight: 600; color: var(--text-primary);">${clientName}</div><div style="font-size: 0.8rem; color: var(--text-secondary);">${escapeHtml(f.user?.phone || '')}</div></td>
                <td>${f.type === 'REPARACION' ? 'Reparación' : 'Venta'}</td>
                <td>${escapeHtml(f.item)}${f.notes ? `<div style="font-size: 0.8rem; color: var(--text-secondary);">${escapeHtml(f.notes)}</div>` : ''}</td>
                <td style="white-space: nowrap;">${formatFuDate(f.deliveredAt)}</td>
                <td style="font-size: 0.85rem;">${steps}</td>
                <td><span class="status-badge" style="background: ${st.bg}; color: ${st.color};">${st.label}</span></td>
                <td style="font-size: 0.85rem; color: var(--text-secondary); max-width: 260px;">${f.lastResponse ? `“${escapeHtml(f.lastResponse.length > 140 ? f.lastResponse.slice(0, 140) + '…' : f.lastResponse)}”<div style="font-size: 0.75rem;">${formatFuDate(f.respondedAt, true)}</div>` : '-'}</td>
                <td style="text-align: right; white-space: nowrap;">${actions.join('')}</td>
            </tr>`;
    }).join('');
}

async function createFollowUp(e) {
    if (e) e.preventDefault();
    const body = {
        type: document.getElementById('fuType').value,
        phone: document.getElementById('fuPhone').value.trim(),
        name: document.getElementById('fuName').value.trim(),
        item: document.getElementById('fuItem').value.trim(),
        deliveredAt: document.getElementById('fuDate').value,
        notes: document.getElementById('fuNotes').value.trim(),
    };
    try {
        const res = await fetch('/api/followups', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            alert('Error: ' + (data.error || 'No se pudo guardar el seguimiento'));
            return;
        }
        if (data.duplicate) alert('Esa entrega ya estaba cargada.');
        document.getElementById('createFollowUpForm').reset();
        initFollowUpsForm();
        await loadFollowUps();
    } catch (err) {
        console.error(err);
        alert('Error de conexión al guardar el seguimiento');
    }
}

function normalizeHeader(h) {
    return String(h || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '');
}

const FU_HEADER_MAP = {
    tipo: 'type',
    telefono: 'phone', celular: 'phone', whatsapp: 'phone', tel: 'phone',
    nombre: 'name', cliente: 'name',
    equipo: 'item', producto: 'item', detalle: 'item', equipoproducto: 'item',
    fecha: 'deliveredAt', fechadeentrega: 'deliveredAt', entrega: 'deliveredAt', fechaentrega: 'deliveredAt',
    notas: 'notes', observaciones: 'notes', nota: 'notes',
};

function cellToDateString(value) {
    if (value === null || value === undefined || value === '') return '';
    if (typeof value === 'number' && window.XLSX) {
        const p = XLSX.SSF.parse_date_code(value);
        if (p) return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
    }
    return String(value).trim();
}

async function importFollowUps() {
    const input = document.getElementById('fuImportFile');
    const resultBox = document.getElementById('fuImportResult');
    const btn = document.getElementById('fuImportBtn');
    if (!input.files || input.files.length === 0) {
        alert('Elegí un archivo .xlsx primero.');
        return;
    }
    if (!window.XLSX) {
        alert('No se pudo cargar el lector de Excel. Revisá la conexión y recargá la página.');
        return;
    }
    btn.disabled = true;
    resultBox.textContent = 'Leyendo archivo...';
    try {
        const buffer = await input.files[0].arrayBuffer();
        const wb = XLSX.read(buffer, { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rawRows = XLSX.utils.sheet_to_json(ws, { defval: '', raw: true });

        const rows = [];
        rawRows.forEach((raw, idx) => {
            const row = { rowNumber: idx + 2 };
            for (const [key, value] of Object.entries(raw)) {
                const field = FU_HEADER_MAP[normalizeHeader(key)];
                if (!field) continue;
                row[field] = field === 'deliveredAt' ? cellToDateString(value) : String(value).trim();
            }
            const isEmpty = !row.phone && !row.item && !row.type;
            if (!isEmpty) rows.push(row);
        });

        if (rows.length === 0) {
            resultBox.textContent = 'No se encontraron filas con datos. Revisá que la primera fila tenga los títulos de las columnas.';
            return;
        }

        resultBox.textContent = `Importando ${rows.length} filas...`;
        const res = await fetch('/api/followups/import', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rows })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            resultBox.innerHTML = `<span style="color: #ef4444;">Error: ${escapeHtml(data.error || 'No se pudo importar')}</span>`;
            return;
        }
        let html = `<span style="color: #22c55e;"><i class='bx bx-check'></i> ${data.created} cargados</span>`;
        if (data.duplicates) html += ` · ${data.duplicates} ya existían`;
        if (data.errors && data.errors.length) {
            html += ` · <span style="color: #ef4444;">${data.errors.length} con error:</span><ul style="margin: 6px 0 0 18px;">` +
                data.errors.slice(0, 30).map(er => `<li>Fila ${er.row}: ${escapeHtml(er.error)}</li>`).join('') + '</ul>';
        }
        resultBox.innerHTML = html;
        input.value = '';
        await loadFollowUps();
    } catch (err) {
        console.error(err);
        resultBox.innerHTML = '<span style="color: #ef4444;">No se pudo leer el archivo. ¿Es un .xlsx válido?</span>';
    } finally {
        btn.disabled = false;
    }
}

function downloadFollowUpTemplate() {
    if (!window.XLSX) {
        alert('No se pudo cargar el generador de Excel. Revisá la conexión y recargá la página.');
        return;
    }
    const data = [
        ['Tipo', 'Telefono', 'Nombre', 'Equipo', 'Fecha', 'Notas'],
        ['Reparación', '11 2345-6789', 'Juan', 'iPhone 13 - cambio de pantalla', '01/12/2026', 'Garantía 3 meses'],
        ['Venta', '351 456-7890', 'María', 'Samsung A55 128GB', '02/12/2026', ''],
    ];
    const ws = XLSX.utils.aoa_to_sheet(data);
    ws['!cols'] = [{ wch: 12 }, { wch: 16 }, { wch: 14 }, { wch: 32 }, { wch: 12 }, { wch: 24 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Entregas');
    XLSX.writeFile(wb, 'planilla_seguimientos.xlsx');
}

async function openFollowUpChat(userId) {
    let user = allUsers.find(u => u.id === userId);
    if (!user) {
        await loadUsersSilent();
        user = allUsers.find(u => u.id === userId);
    }
    if (user) {
        switchTab('chats');
        selectUser(user);
    }
}

async function setFollowUpStatus(id, status) {
    const msg = status === 'CANCELADO'
        ? '¿Cancelar este seguimiento? No se enviarán los mensajes pendientes.'
        : '¿Marcar el problema como resuelto? El seguimiento sigue con los envíos programados.';
    if (!confirm(msg)) return;
    try {
        const res = await fetch(`/api/followups/${id}/status`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status })
        });
        if (!res.ok) alert('No se pudo actualizar el seguimiento');
        await loadFollowUps();
    } catch (err) {
        console.error(err);
    }
}

async function retryFollowUp(id) {
    try {
        const res = await fetch(`/api/followups/${id}/retry`, { method: 'POST' });
        if (!res.ok) alert('No se pudo reintentar');
        else alert('Listo. Se va a reintentar en el próximo envío automático (dentro del horario de 10 a 19 hs).');
        await loadFollowUps();
    } catch (err) {
        console.error(err);
    }
}

async function deleteFollowUp(id) {
    if (!confirm('¿Eliminar este seguimiento? Los mensajes ya enviados quedan en el chat.')) return;
    try {
        const res = await fetch(`/api/followups/${id}`, { method: 'DELETE' });
        if (!res.ok) alert('No se pudo eliminar');
        await loadFollowUps();
    } catch (err) {
        console.error(err);
    }
}

async function sendFollowUpNow(id) {
    if (!confirm('¿Enviar ahora el mensaje de seguimiento a este cliente? Se manda el próximo envío pendiente (o se reenvía el último), sin esperar la fecha ni el horario.')) return;
    try {
        const res = await fetch(`/api/followups/${id}/send-now`, { method: 'POST' });
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
            alert(`Enviado (${data.stepKey || 'seguimiento'}). Revisá el WhatsApp del cliente.`);
        } else {
            alert('No se pudo enviar: ' + (data.error || 'error desconocido'));
        }
        await loadFollowUps();
    } catch (err) {
        console.error(err);
        alert('Error de conexión al enviar');
    }
}
