/**
 * JPlink - Application de messages anonymes
 * Architecture modulaire, état géré dans appState, persistance localStorage
 */

// ============================================================
//  ÉTAT DE L'APPLICATION
// ============================================================
const DEFAULT_STATE = {
  profile: {
    username: 'Anonyme',
    bio: 'Partagez vos pensées anonymement.',
    avatar: 'https://ui-avatars.com/api/?name=Anonyme&background=6C63FF&color=fff&size=128',
    slug: 'anon'
  },
  messages: [],
  replies: [],
  prompts: [
    'Envoie-moi un message anonyme',
    'Dis-moi ce que tu penses de moi',
    'Pose-moi n’importe quelle question',
    'Un secret que tu veux partager ?',
    'Quel est ton plus grand rêve ?'
  ],
  blockedWords: ['insulte', 'grosmot', 'spam', 'offensant'],
  settings: {
    theme: 'light'
  },
  messageIdCounter: 0,
  replyIdCounter: 0
};

let appState = loadState();

// ============================================================
//  GESTION DE LA PERSISTANCE
// ============================================================
function loadState() {
  try {
    const saved = localStorage.getItem('jplink_state');
    if (saved) {
      const parsed = JSON.parse(saved);
      // Fusion avec defaults pour les nouvelles clés
      return { ...DEFAULT_STATE, ...parsed };
    }
  } catch (e) { console.warn('Erreur de chargement', e); }
  return { ...DEFAULT_STATE };
}

function saveState() {
  try {
    localStorage.setItem('jplink_state', JSON.stringify(appState));
  } catch (e) { console.warn('Erreur de sauvegarde', e); }
}

// ============================================================
//  UTILITAIRES
// ============================================================
function generateId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

function slugify(text) {
  return text.toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30) || 'anon';
}

function getPublicLink() {
  return `#/public/${appState.profile.slug}`;
}

function formatDate(ts) {
  const d = new Date(ts);
  return d.toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

// ============================================================
//  MODÉRATION
// ============================================================
function isMessageBlocked(text) {
  const lower = text.toLowerCase();
  for (const word of appState.blockedWords) {
    if (lower.includes(word.toLowerCase())) return true;
  }
  return false;
}

// Anti-spam simple : 5 messages max par session (sessionStorage)
function checkSpam() {
  const count = parseInt(sessionStorage.getItem('jplink_spam_count') || '0');
  if (count >= 5) return false;
  sessionStorage.setItem('jplink_spam_count', String(count + 1));
  return true;
}

// ============================================================
//  CRÉATION DE MESSAGES
// ============================================================
function createMessage(content, isAnon = true) {
  const id = generateId();
  const msg = {
    id,
    content,
    isAnon,
    date: Date.now(),
    read: false,
    archived: false,
    deleted: false,
    reported: false,
    replyId: null,
    replied: false
  };
  appState.messages.push(msg);
  appState.messageIdCounter++;
  saveState();
  return msg;
}

function createReply(messageId, content) {
  const reply = {
    id: generateId(),
    messageId,
    content,
    date: Date.now()
  };
  appState.replies.push(reply);
  // Marquer le message comme répondu
  const msg = appState.messages.find(m => m.id === messageId);
  if (msg) {
    msg.replied = true;
    msg.replyId = reply.id;
  }
  saveState();
  return reply;
}

// ============================================================
//  RENDU - VUES
// ============================================================
function renderView(viewName) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  const target = document.getElementById(`view-${viewName}`);
  if (target) target.classList.add('active');
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  const navBtn = document.querySelector(`.nav-btn[data-view="${viewName}"]`);
  if (navBtn) navBtn.classList.add('active');
}

// ============================================================
//  RENDU - PROFIL
// ============================================================
function renderProfile() {
  const p = appState.profile;
  document.getElementById('profile-username').textContent = p.username;
  document.getElementById('profile-bio').textContent = p.bio;
  document.getElementById('profile-avatar-img').src = p.avatar;
  document.getElementById('profile-public-link').textContent = getPublicLink().replace('#', '');
  // Public overlay
  document.getElementById('public-username').textContent = p.username;
  document.getElementById('public-bio').textContent = p.bio;
  document.getElementById('public-avatar').src = p.avatar;
  renderPrompts();
}

function renderPrompts() {
  const container = document.getElementById('prompts-list');
  container.innerHTML = '';
  appState.prompts.forEach((text, index) => {
    const div = document.createElement('div');
    div.className = 'prompt-item';
    div.innerHTML = `
      <span>${text}</span>
      <div class="prompt-actions">
        <button data-index="${index}" class="prompt-use" title="Utiliser"><i class="fas fa-arrow-right"></i></button>
        <button data-index="${index}" class="prompt-delete" title="Supprimer"><i class="fas fa-trash-alt"></i></button>
      </div>
    `;
    container.appendChild(div);
  });
  // Événements
  container.querySelectorAll('.prompt-use').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const idx = parseInt(e.currentTarget.dataset.index);
      const text = appState.prompts[idx];
      document.getElementById('public-message-input').value = text;
      showToast('Prompt copié dans le champ de message', 'success');
    });
  });
  container.querySelectorAll('.prompt-delete').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const idx = parseInt(e.currentTarget.dataset.index);
      appState.prompts.splice(idx, 1);
      saveState();
      renderPrompts();
      showToast('Prompt supprimé', 'warning');
    });
  });
  // Public prompts
  const pubContainer = document.getElementById('public-prompts');
  pubContainer.innerHTML = appState.prompts.map(t => `<span class="prompt-chip">${t}</span>`).join('');
}

// ============================================================
//  RENDU - BOÎTE DE RÉCEPTION
// ============================================================
let currentFilter = 'all';

function renderInbox() {
  const container = document.getElementById('messages-list');
  const empty = document.getElementById('empty-inbox');
  let messages = appState.messages.filter(m => !m.deleted);
  
  if (currentFilter === 'unread') {
    messages = messages.filter(m => !m.read);
  } else if (currentFilter === 'archived') {
    messages = messages.filter(m => m.archived);
  } else {
    messages = messages.filter(m => !m.archived);
  }
  
  // Trier par date décroissante
  messages.sort((a, b) => b.date - a.date);
  
  container.innerHTML = '';
  if (messages.length === 0) {
    empty.style.display = 'block';
    container.appendChild(empty);
  } else {
    empty.style.display = 'none';
    messages.forEach(msg => {
      const card = document.createElement('div');
      card.className = `message-card ${msg.read ? 'read' : 'unread'} ${msg.archived ? 'archived' : ''}`;
      const reply = appState.replies.find(r => r.messageId === msg.id);
      card.innerHTML = `
        <div class="msg-header">
          <span class="msg-date">${formatDate(msg.date)}</span>
          <span>${msg.isAnon ? '🔒 Anonyme' : '👤 Identifié'}</span>
        </div>
        <div class="msg-content">${escapeHtml(msg.content)}</div>
        <div class="msg-actions">
          <button class="reply-btn" data-id="${msg.id}"><i class="fas fa-reply"></i> Répondre</button>
          ${!msg.read ? `<button class="mark-read-btn" data-id="${msg.id}"><i class="fas fa-check"></i> Marquer lu</button>` : ''}
          ${!msg.archived ? `<button class="archive-btn" data-id="${msg.id}"><i class="fas fa-archive"></i> Archiver</button>` : `<button class="unarchive-btn" data-id="${msg.id}"><i class="fas fa-undo"></i> Désarchiver</button>`}
          <button class="report-btn" data-id="${msg.id}"><i class="fas fa-flag"></i> Signaler</button>
          <button class="delete-btn" data-id="${msg.id}"><i class="fas fa-trash"></i> Supprimer</button>
        </div>
        ${reply ? `<div class="msg-reply"><strong>Votre réponse :</strong> ${escapeHtml(reply.content)}</div>` : ''}
      `;
      container.appendChild(card);
    });
    // Événements
    container.querySelectorAll('.reply-btn').forEach(btn => {
      btn.addEventListener('click', (e) => openReplyModal(e.currentTarget.dataset.id));
    });
    container.querySelectorAll('.mark-read-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const id = e.currentTarget.dataset.id;
        markMessageRead(id);
        renderInbox();
        updateBadges();
      });
    });
    container.querySelectorAll('.archive-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const id = e.currentTarget.dataset.id;
        archiveMessage(id);
        renderInbox();
        updateBadges();
      });
    });
    container.querySelectorAll('.unarchive-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const id = e.currentTarget.dataset.id;
        unarchiveMessage(id);
        renderInbox();
      });
    });
    container.querySelectorAll('.report-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const id = e.currentTarget.dataset.id;
        reportMessage(id);
        renderInbox();
        showToast('Message signalé', 'warning');
      });
    });
    container.querySelectorAll('.delete-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        if (confirm('Supprimer ce message définitivement ?')) {
          const id = e.currentTarget.dataset.id;
          deleteMessage(id);
          renderInbox();
          updateBadges();
        }
      });
    });
  }
  updateBadges();
}

function markMessageRead(id) {
  const msg = appState.messages.find(m => m.id === id);
  if (msg) { msg.read = true; saveState(); }
}
function archiveMessage(id) {
  const msg = appState.messages.find(m => m.id === id);
  if (msg) { msg.archived = true; saveState(); }
}
function unarchiveMessage(id) {
  const msg = appState.messages.find(m => m.id === id);
  if (msg) { msg.archived = false; saveState(); }
}
function reportMessage(id) {
  const msg = appState.messages.find(m => m.id === id);
  if (msg) { msg.reported = true; saveState(); }
}
function deleteMessage(id) {
  const msg = appState.messages.find(m => m.id === id);
  if (msg) { msg.deleted = true; saveState(); }
}

function updateBadges() {
  const unread = appState.messages.filter(m => !m.read && !m.deleted && !m.archived).length;
  const badge = document.getElementById('inbox-badge');
  const notifBadge = document.getElementById('notif-badge');
  if (unread > 0) {
    badge.textContent = unread;
    badge.classList.add('show');
    notifBadge.textContent = unread;
    notifBadge.classList.add('show');
  } else {
    badge.classList.remove('show');
    notifBadge.classList.remove('show');
  }
}

// ============================================================
//  RENDU - STATISTIQUES
// ============================================================
function renderStats() {
  const total = appState.messages.filter(m => !m.deleted).length;
  const replies = appState.replies.length;
  const read = appState.messages.filter(m => m.read && !m.deleted).length;
  const openRate = total > 0 ? Math.round((read / total) * 100) : 0;
  const reported = appState.messages.filter(m => m.reported && !m.deleted).length;
  
  document.getElementById('stat-total').textContent = total;
  document.getElementById('stat-replies').textContent = replies;
  document.getElementById('stat-open-rate').textContent = openRate + '%';
  document.getElementById('stat-reported').textContent = reported;
}

// ============================================================
//  MODALE RÉPONSE
// ============================================================
let currentReplyMessageId = null;

function openReplyModal(messageId) {
  currentReplyMessageId = messageId;
  const msg = appState.messages.find(m => m.id === messageId);
  if (!msg) return;
  document.getElementById('reply-message-preview').textContent = msg.content;
  document.getElementById('reply-input').value = '';
  document.getElementById('reply-modal').classList.add('show');
}

function closeReplyModal() {
  document.getElementById('reply-modal').classList.remove('show');
  currentReplyMessageId = null;
}

// ============================================================
//  MODALE ÉDITION PROFIL
// ============================================================
function openEditProfileModal() {
  const p = appState.profile;
  document.getElementById('edit-pseudo').value = p.username;
  document.getElementById('edit-bio').value = p.bio;
  document.getElementById('edit-avatar').value = p.avatar;
  document.getElementById('edit-profile-modal').classList.add('show');
}

function closeEditProfileModal() {
  document.getElementById('edit-profile-modal').classList.remove('show');
}

// ============================================================
//  TOASTS
// ============================================================
function showToast(message, type = 'info', duration = 3000) {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.innerHTML = `<span>${message}</span>`;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(-10px)';
    setTimeout(() => toast.remove(), 300);
  }, duration);
}

// ============================================================
//  THÈME
// ============================================================
function toggleTheme() {
  const app = document.getElementById('app');
  const isDark = app.classList.contains('theme-dark');
  app.classList.toggle('theme-dark', !isDark);
  app.classList.toggle('theme-light', isDark);
  appState.settings.theme = isDark ? 'dark' : 'light';
  saveState();
  updateThemeIcon();
}

function updateThemeIcon() {
  const isDark = document.getElementById('app').classList.contains('theme-dark');
  const icon = document.querySelector('#btn-theme-toggle i');
  const icon2 = document.querySelector('#btn-theme-toggle-settings i');
  if (isDark) {
    icon.className = 'fas fa-sun';
    if (icon2) icon2.className = 'fas fa-sun';
  } else {
    icon.className = 'fas fa-moon';
    if (icon2) icon2.className = 'fas fa-moon';
  }
}

function loadTheme() {
  const theme = appState.settings.theme || 'light';
  const app = document.getElementById('app');
  app.classList.add(theme === 'dark' ? 'theme-dark' : 'theme-light');
  updateThemeIcon();
}

// ============================================================
//  ESCAPE HTML
// ============================================================
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// ============================================================
//  INITIALISATION
// ============================================================
function init() {
  loadTheme();
  
  // Vérifier si le slug est vide
  if (!appState.profile.slug || appState.profile.slug === '') {
    appState.profile.slug = slugify(appState.profile.username);
    saveState();
  }
  
  renderProfile();
  renderInbox();
  renderStats();
  
  // Navigation
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const view = btn.dataset.view;
      renderView(view);
      if (view === 'inbox') renderInbox();
      if (view === 'stats') renderStats();
      if (view === 'profile') renderProfile();
    });
  });
  
  // Profil - éditer
  document.getElementById('btn-edit-profile').addEventListener('click', openEditProfileModal);
  document.querySelector('#edit-profile-modal .close-modal').addEventListener('click', closeEditProfileModal);
  document.getElementById('edit-profile-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const username = document.getElementById('edit-pseudo').value.trim();
    const bio = document.getElementById('edit-bio').value.trim();
    const avatar = document.getElementById('edit-avatar').value.trim();
    if (username) {
      appState.profile.username = username;
      appState.profile.bio = bio || 'Partagez vos pensées anonymement.';
      appState.profile.avatar = avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(username)}&background=6C63FF&color=fff&size=128`;
      appState.profile.slug = slugify(username);
      saveState();
      renderProfile();
      closeEditProfileModal();
      showToast('Profil mis à jour !', 'success');
    }
  });
  
  // Avatar upload
  document.getElementById('avatar-upload').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        appState.profile.avatar = ev.target.result;
        saveState();
        renderProfile();
        showToast('Photo mise à jour', 'success');
      };
      reader.readAsDataURL(file);
    }
  });
  
  // Copier le lien
  document.getElementById('btn-copy-link').addEventListener('click', () => {
    const link = getPublicLink().replace('#', '');
    navigator.clipboard?.writeText(window.location.origin + window.location.pathname + '#' + link)
      .then(() => showToast('Lien copié !', 'success'))
      .catch(() => {
        // Fallback
        const input = document.createElement('input');
        input.value = window.location.origin + window.location.pathname + '#' + link;
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        input.remove();
        showToast('Lien copié !', 'success');
      });
  });
  
  // Voir page publique
  document.getElementById('btn-view-public').addEventListener('click', () => {
    document.getElementById('public-overlay').classList.add('show');
    document.getElementById('public-message-input').value = '';
    document.getElementById('public-message-feedback').textContent = '';
  });
  document.getElementById('btn-close-public').addEventListener('click', () => {
    document.getElementById('public-overlay').classList.remove('show');
  });
  // Fermer avec overlay
  document.getElementById('public-overlay').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
      document.getElementById('public-overlay').classList.remove('show');
    }
  });
  
  // Envoi message public
  document.getElementById('public-send-btn').addEventListener('click', () => {
    const input = document.getElementById('public-message-input');
    const feedback = document.getElementById('public-message-feedback');
    const text = input.value.trim();
    if (!text) {
      feedback.textContent = 'Veuillez écrire un message.';
      feedback.className = 'feedback-error';
      return;
    }
    // Modération
    if (isMessageBlocked(text)) {
      feedback.textContent = 'Ce message contient des mots interdits.';
      feedback.className = 'feedback-error';
      return;
    }
    if (!checkSpam()) {
      feedback.textContent = 'Vous avez envoyé trop de messages récemment. Attendez un peu.';
      feedback.className = 'feedback-error';
      return;
    }
    // Créer le message
    createMessage(text, true);
    input.value = '';
    feedback.textContent = 'Message envoyé anonymement ! ✅';
    feedback.className = 'feedback-success';
    showToast('Nouveau message anonyme reçu !', 'success');
    updateBadges();
    renderInbox();
    renderStats();
  });
  
  // Prompts - ajout
  document.getElementById('btn-add-prompt').addEventListener('click', () => {
    const newPrompt = prompt('Nouveau prompt :');
    if (newPrompt && newPrompt.trim()) {
      appState.prompts.push(newPrompt.trim());
      saveState();
      renderPrompts();
      showToast('Prompt ajouté', 'success');
    }
  });
  
  // Réponse
  document.querySelector('#reply-modal .close-modal').addEventListener('click', closeReplyModal);
  document.getElementById('reply-send-btn').addEventListener('click', () => {
    const input = document.getElementById('reply-input');
    const text = input.value.trim();
    if (!text) {
      showToast('Veuillez écrire une réponse.', 'error');
      return;
    }
    if (currentReplyMessageId) {
      createReply(currentReplyMessageId, text);
      closeReplyModal();
      renderInbox();
      renderStats();
      showToast('Réponse envoyée !', 'success');
    }
  });
  
  // Filtres inbox
  document.querySelectorAll('.filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentFilter = btn.dataset.filter;
      renderInbox();
    });
  });
  
  // Thème
  document.getElementById('btn-theme-toggle').addEventListener('click', toggleTheme);
  document.getElementById('btn-theme-toggle-settings').addEventListener('click', toggleTheme);
  
  // Réinitialisation
  document.getElementById('btn-reset-data').addEventListener('click', () => {
    if (confirm('Voulez-vous vraiment réinitialiser toutes les données ? Cette action est irréversible.')) {
      localStorage.removeItem('jplink_state');
      sessionStorage.removeItem('jplink_spam_count');
      appState = { ...DEFAULT_STATE };
      saveState();
      renderProfile();
      renderInbox();
      renderStats();
      showToast('Données réinitialisées', 'warning');
    }
  });
  
  // Modération - afficher mots bloqués
  document.getElementById('btn-moderation-settings').addEventListener('click', () => {
    const panel = document.getElementById('moderation-panel');
    const isVisible = panel.style.display !== 'none';
    panel.style.display = isVisible ? 'none' : 'block';
    if (!isVisible) renderBlockedWords();
  });
  
  function renderBlockedWords() {
    const container = document.getElementById('blocked-words-list');
    container.innerHTML = '';
    appState.blockedWords.forEach((word, idx) => {
      const tag = document.createElement('span');
      tag.className = 'blocked-word-tag';
      tag.innerHTML = `${word} <button data-index="${idx}"><i class="fas fa-times"></i></button>`;
      container.appendChild(tag);
    });
    container.querySelectorAll('button').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const idx = parseInt(e.currentTarget.dataset.index);
        appState.blockedWords.splice(idx, 1);
        saveState();
        renderBlockedWords();
        showToast('Mot supprimé', 'info');
      });
    });
  }
  
  document.getElementById('btn-add-blocked-word').addEventListener('click', () => {
    const input = document.getElementById('new-blocked-word');
    const word = input.value.trim();
    if (word && !appState.blockedWords.includes(word)) {
      appState.blockedWords.push(word);
      saveState();
      renderBlockedWords();
      input.value = '';
      showToast('Mot ajouté', 'success');
    }
  });
  
  // Gestion des clics sur les notifications
  document.getElementById('btn-notifications').addEventListener('click', () => {
    renderView('inbox');
    renderInbox();
  });
  
  // Mise à jour périodique des badges (si d'autres onglets changent)
  setInterval(() => {
    updateBadges();
  }, 5000);
  
  // Initialisation des stats
  renderStats();
  updateBadges();
  
  // Navigation initiale
  renderView('profile');
}

// Lancer l'application après chargement du DOM
document.addEventListener('DOMContentLoaded', init);