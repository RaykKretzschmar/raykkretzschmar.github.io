const MANUAL_PUBLICATIONS = {
    Preprint: [
        {
            title: 'Reliable evaluation for small molecule machine learning',
            authors: [
                'Leopold Brinkmann',
                'Rayk Kretzschmar',
                'Jonas A. Emmert',
                'Gordan Prastalo',
                'Alberto Dalla Tomba',
                'Fleming Kretschmer',
                'Sebastian Böcker'
            ],
            topics: ['Small Molecule Machine Learning', 'Cross-Validation', 'Cheminformatics'],
            year: '2026',
            venue: 'arXiv preprint',
            statusLabel: 'Preprint',
            statusClass: 'ongoing',
            externalIds: [
                {
                    type: 'arXiv',
                    value: '2612.01328',
                    url: 'https://arxiv.org/abs/2612.01328'
                }
            ]
        }
    ],
    Conference: [
        {
            title: 'Evaluating Pre-training Objectives for TITE',
            authors: ['Ferdinand Schlatt', 'Rayk Kretzschmar', 'Matthias Hagen'],
            topics: ['Information Retrieval', 'Pre-training', 'Efficient Language Models'],
            year: '2026',
            venue: 'CLEF 2026, Lecture Notes in Computer Science',
            pages: '154–168',
            externalIds: [
                {
                    type: 'DOI',
                    value: '10.1007/978-3-032-39150-6_12',
                    url: 'https://doi.org/10.1007/978-3-032-39150-6_12'
                }
            ]
        }
    ],
    Thesis: [
        {
            title: 'Evaluating pre-training techniques for single-vector encoder models',
            authors: ['Rayk Kretzschmar'],
            topics: ['Information Retrieval', 'Natural Language Processing', 'Machine Learning'],
            year: '2026',
            venue: "Master's Thesis, Friedrich Schiller University Jena (submitted 2025, published 2026)",
            externalIds: [
                {
                    type: 'DOI',
                    value: '10.22032/dbt.69588',
                    url: 'https://doi.org/10.22032/dbt.69588'
                }
            ]
        }
    ],
};

function escapeHtml(value = '') {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function setupMobileMenu() {
    const burger = document.getElementById('burger-menu');
    const navLinks = document.getElementById('nav-links');

    if (!burger || !navLinks) {
        return;
    }

    burger.addEventListener('click', () => {
        const expanded = burger.getAttribute('aria-expanded') === 'true';
        burger.setAttribute('aria-expanded', String(!expanded));
        navLinks.classList.toggle('nav-active');
    });

    document.querySelectorAll('.nav-link-item').forEach((link) => {
        link.addEventListener('click', () => {
            navLinks.classList.remove('nav-active');
            burger.setAttribute('aria-expanded', 'false');
        });
    });

    document.addEventListener('click', (event) => {
        const clickedInsideNav = navLinks.contains(event.target) || burger.contains(event.target);
        if (!clickedInsideNav) {
            navLinks.classList.remove('nav-active');
            burger.setAttribute('aria-expanded', 'false');
        }
    });
}

function setupGravityModal() {
    const trigger = document.getElementById('open-gravity-sim');
    const modal = document.getElementById('gravity-modal');
    const closeButton = document.getElementById('gravity-modal-close');

    if (!trigger || !modal || !closeButton || typeof GravitySimulation === 'undefined') {
        return;
    }

    let gravitySim = null;
    let updateModalControlsUI = () => {};

    function openModal(event) {
        event.preventDefault();
        modal.hidden = false;
        modal.setAttribute('aria-hidden', 'false');
        document.body.classList.add('gravity-modal-open');

        if (!gravitySim) {
            gravitySim = new GravitySimulation('gravity-modal-canvas', {
                containerId: 'gravity-modal-canvas-wrap',
                onStateChange: (state) => updateModalControlsUI(state)
            });

            if (typeof bindGravityControls === 'function') {
                updateModalControlsUI = bindGravityControls(gravitySim, {
                    launchBtn: document.getElementById('modal-ctrl-launch'),
                    panBtn: document.getElementById('modal-ctrl-pan'),
                    zoomOutBtn: document.getElementById('modal-ctrl-zoom-out'),
                    zoomInBtn: document.getElementById('modal-ctrl-zoom-in'),
                    pauseBtn: document.getElementById('modal-ctrl-pause'),
                    centerBtn: document.getElementById('modal-ctrl-center'),
                    resetBtn: document.getElementById('modal-ctrl-reset'),
                    countEl: document.getElementById('modal-ctrl-count')
                });
            }
        }

        gravitySim.start();
        requestAnimationFrame(() => {
            if (gravitySim) {
                gravitySim.resizeCanvas();
            }
        });
        closeButton.focus();
    }

    function closeModal() {
        if (gravitySim) {
            gravitySim.stop();
        }

        modal.hidden = true;
        modal.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('gravity-modal-open');
        trigger.focus();
    }

    trigger.addEventListener('click', openModal);
    closeButton.addEventListener('click', closeModal);

    modal.addEventListener('click', (event) => {
        if (event.target === modal) {
            closeModal();
        }
    });

    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !modal.hidden) {
            closeModal();
        }
    });
}

function pickPrimaryExternalId(externalIds = []) {
    if (!Array.isArray(externalIds) || externalIds.length === 0) {
        return null;
    }

    const priorityOrder = ['DOI', 'ARXIV'];
    for (const priorityType of priorityOrder) {
        const match = externalIds.find((id) => String(id.type || '').toUpperCase() === priorityType);
        if (match) {
            return match;
        }
    }

    return externalIds[0];
}

function renderPublicationGroups(publicationsByType) {
    return Object.entries(publicationsByType)
        .map(([type, entries]) => {
            const items = entries
                .map((entry) => {
                    const externalId = pickPrimaryExternalId(entry.externalIds);
                    const externalLabel = externalId
                        ? `${escapeHtml(externalId.type)}: ${escapeHtml(externalId.value)}`
                        : 'No DOI/arXiv listed';
                    const externalLink = externalId && externalId.url
                        ? `<a href="${escapeHtml(externalId.url)}" target="_blank" rel="noopener noreferrer">${externalLabel}</a>`
                        : externalLabel;
                    const authorsText = entry.authors && entry.authors.length > 0
                        ? entry.authors.join(', ')
                        : 'Authors not listed';
                    const topicsText = entry.topics && entry.topics.length > 0
                        ? entry.topics.join(', ')
                        : 'Topic not listed';
                    const publicationDetails = [entry.year, entry.venue, entry.pages ? `pp. ${entry.pages}` : '']
                        .filter(Boolean)
                        .join(' · ');
                    const statusLabel = entry.statusLabel || (type === 'Preprint' ? 'Preprint' : 'Published');
                    const statusClass = entry.statusClass || (type === 'Preprint' ? 'ongoing' : 'published');

                    return `
                        <li>
                            <span class="pub-title">${escapeHtml(entry.title)}</span>
                            <span class="pub-authors">Authors: ${escapeHtml(authorsText)}</span>
                            <span class="pub-topics">Topics: ${escapeHtml(topicsText)}</span>
                            <span class="pub-meta">${escapeHtml(publicationDetails || 'Publication details not provided')}</span>
                            <span class="status ${escapeHtml(statusClass)}">${escapeHtml(statusLabel)}</span>
                            <p class="contribution-note">${externalLink}</p>
                        </li>
                    `;
                })
                .join('');

            return `
                <article class="publication-group">
                    <h3>${type}</h3>
                    <ul>${items}</ul>
                </article>
            `;
        })
        .join('');
}

async function loadPublications() {
    const container = document.getElementById('publications-list');

    if (!container) {
        return;
    }

    container.innerHTML = renderPublicationGroups(MANUAL_PUBLICATIONS);
}

function setupContactForm() {
    const contactForm = document.getElementById('contact-form');
    const formStatus = document.getElementById('form-status');

    if (!contactForm) {
        return;
    }

    contactForm.addEventListener('submit', async (event) => {
        event.preventDefault();

        const submitButton = contactForm.querySelector('button[type="submit"]');
        const originalButtonText = submitButton.textContent;

        submitButton.disabled = true;
        submitButton.textContent = 'Sending...';
        if (formStatus) {
            formStatus.textContent = 'Sending your message...';
        }

        const data = Object.fromEntries(new FormData(contactForm).entries());

        try {
            const response = await fetch('/api/contact', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(data)
            });

            const result = await response.json();

            if (!response.ok) {
                throw new Error(result.error || 'Unknown error');
            }

            contactForm.reset();
            if (formStatus) {
                formStatus.textContent = 'Message sent successfully. Thank you for reaching out.';
            }
        } catch (error) {
            console.error('Failed to submit contact form:', error);
            if (formStatus) {
                formStatus.textContent = 'Could not send message right now. Please try again later.';
            }
        } finally {
            submitButton.disabled = false;
            submitButton.textContent = originalButtonText;
        }
    });
}

function setupChatWidget() {
    const chatWindow = document.getElementById('chat-window');
    const chatToggleBtn = document.getElementById('chat-toggle-btn');
    const chatCloseBtn = document.getElementById('chat-close-btn');
    const chatSendBtn = document.getElementById('chat-send-btn');
    const chatInput = document.getElementById('chat-input');
    const chatConsent = document.getElementById('chat-consent');
    const chatConsentCheckbox = document.getElementById('chat-consent-checkbox');

    if (!chatWindow || !chatToggleBtn || !chatCloseBtn || !chatSendBtn || !chatInput) {
        return;
    }

    const syncConsentState = (focusInput = false) => {
        const consented = Boolean(chatConsentCheckbox && chatConsentCheckbox.checked);
        chatInput.disabled = !consented;
        chatSendBtn.disabled = !consented;
        chatInput.placeholder = consented
            ? 'Ask something about Rayk...'
            : 'Accept privacy notice above to chat...';

        if (chatConsent) {
            chatConsent.classList.toggle('consented', consented);
        }

        if (consented && focusInput) {
            chatInput.focus();
        }
    };

    if (chatConsentCheckbox) {
        chatConsentCheckbox.addEventListener('change', () => syncConsentState(true));
    }
    syncConsentState(false);

    const toggleChat = () => {
        chatWindow.classList.toggle('active');
        if (chatWindow.classList.contains('active')) {
            if (chatConsentCheckbox && !chatConsentCheckbox.checked) {
                chatConsentCheckbox.focus();
            } else {
                chatInput.focus();
            }
        }
    };

    chatToggleBtn.addEventListener('click', toggleChat);
    chatCloseBtn.addEventListener('click', toggleChat);

    chatSendBtn.addEventListener('click', sendChatMessage);
    chatInput.addEventListener('keypress', (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            sendChatMessage();
        }
    });
}

function addChatMessage(text, sender) {
    const messagesContainer = document.getElementById('chat-messages');
    const typingIndicator = document.getElementById('typing-indicator');

    if (!messagesContainer || !typingIndicator) {
        return;
    }

    const messageDiv = document.createElement('div');
    messageDiv.classList.add('message', sender);
    messageDiv.textContent = text;

    messagesContainer.insertBefore(messageDiv, typingIndicator);
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

const MAX_CHAT_MESSAGE_LENGTH = 500;
let isChatSending = false;

async function sendChatMessage() {
    const input = document.getElementById('chat-input');
    const sendBtn = document.getElementById('chat-send-btn');
    const messagesContainer = document.getElementById('chat-messages');
    const typingIndicator = document.getElementById('typing-indicator');
    const chatConsentCheckbox = document.getElementById('chat-consent-checkbox');

    if (!input || !messagesContainer || !typingIndicator || isChatSending) {
        return;
    }

    if (!chatConsentCheckbox || !chatConsentCheckbox.checked) {
        return;
    }

    const message = input.value.trim();
    if (!message) {
        return;
    }

    if (message.length > MAX_CHAT_MESSAGE_LENGTH) {
        addChatMessage(`Please keep your message under ${MAX_CHAT_MESSAGE_LENGTH} characters.`, 'bot');
        return;
    }

    isChatSending = true;
    if (sendBtn) {
        sendBtn.disabled = true;
    }

    addChatMessage(message, 'user');
    input.value = '';

    typingIndicator.style.display = 'block';
    messagesContainer.scrollTop = messagesContainer.scrollHeight;

    try {
        const response = await fetch('/api/chat', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ message, consent: true })
        });

        let data = {};
        try {
            data = await response.json();
        } catch {
            data = {};
        }

        typingIndicator.style.display = 'none';

        if (!response.ok) {
            addChatMessage(
                data.reply || 'Sorry, I am having trouble connecting right now. Please try again later.',
                'bot'
            );
            console.error('Chat API error:', data.error || response.statusText);
            return;
        }

        addChatMessage(data.reply || 'Sorry, I could not generate a response.', 'bot');
    } catch (error) {
        typingIndicator.style.display = 'none';
        addChatMessage('Network error. Please check your connection and try again.', 'bot');
        console.error('Chat network error:', error);
    } finally {
        isChatSending = false;
        if (sendBtn && chatConsentCheckbox && chatConsentCheckbox.checked) {
            sendBtn.disabled = false;
        }
    }
}

document.addEventListener('DOMContentLoaded', () => {
    setupMobileMenu();
    setupGravityModal();
    setupContactForm();
    setupChatWidget();
    loadPublications();
});
