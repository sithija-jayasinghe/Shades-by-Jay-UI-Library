// Admin page: review submitted components.
// The database decides who is an admin (see section 5 of supabase_setup.sql).
// This page only shows or hides things to match.

const CATEGORIES = ['buttons', 'cards', 'loaders', 'inputs', 'forms', 'switches', 'other'];

const overlay = document.getElementById('loginOverlay');
const loginMessage = document.getElementById('loginMessage');
const loginBtn = document.getElementById('adminLogin');
const logoutBtns = document.querySelectorAll('[data-admin-logout]');
const pendingGrid = document.getElementById('pendingGrid');

function showLogin(message, { canSignIn = false, canSignOut = false } = {}) {
    loginMessage.textContent = message;
    loginBtn.style.display = canSignIn ? '' : 'none';
    overlay.querySelector('[data-admin-logout]').style.display = canSignOut ? '' : 'none';
    overlay.style.display = 'flex';
    pendingGrid.replaceChildren();
}

async function checkAccess() {
    if (!window.supabaseClient) {
        showLogin(DATABASE_UNAVAILABLE_MESSAGE);
        return;
    }

    const { data: { session }, error: sessionError } = await window.supabaseClient.auth.getSession();
    if (sessionError || !session) {
        showLogin('Sign in with the admin GitHub account.', { canSignIn: true });
        return;
    }

    const { data, error } = await window.supabaseClient
        .from('admins')
        .select('user_id')
        .eq('user_id', session.user.id)
        .maybeSingle();

    if (error) {
        console.error('Error checking admin access:', error);
        showLogin(isDatabaseUnavailable(error)
            ? 'The database is unavailable right now. Please try again later.'
            : 'Could not check admin access. Please try again.', { canSignOut: true });
        return;
    }

    if (!data) {
        showLogin('This account is not an admin.', { canSignOut: true });
        return;
    }

    overlay.style.display = 'none';
    loadPending();
}

async function signIn() {
    if (!(await canReachDatabase())) {
        showToast('The database is unavailable right now. Please try again later.', 'error');
        return;
    }

    const { error } = await window.supabaseClient.auth.signInWithOAuth({
        provider: 'github',
        options: { redirectTo: window.location.origin + window.location.pathname }
    });
    if (error) showToast('Sign in failed: ' + error.message, 'error');
}

async function signOut() {
    await window.supabaseClient.auth.signOut({ scope: 'local' });
    checkAccess();
}

function showGridMessage(message) {
    const text = document.createElement('p');
    text.textContent = message;
    pendingGrid.replaceChildren(text);
}

async function loadPending() {
    showGridMessage('Loading...');

    const { data, error } = await window.supabaseClient
        .from('components')
        .select('*')
        .eq('status', 'pending')
        .order('created_at', { ascending: false });

    if (error) {
        showGridMessage('Error: ' + error.message);
        return;
    }

    if (data.length === 0) {
        showGridMessage('No pending submissions.');
        return;
    }

    pendingGrid.replaceChildren(...data.map(createPendingCard));
}

// Submissions come from strangers. The empty sandbox attribute stops their code
// from running scripts or reaching this page, where an admin is signed in.
function createPreview(component) {
    const frame = document.createElement('iframe');
    frame.className = 'pending-preview';
    frame.title = 'Preview of ' + component.name;
    frame.setAttribute('sandbox', '');
    frame.srcdoc = `<!DOCTYPE html><style>
        html, body { height: 100%; margin: 0; }
        body { display: flex; align-items: center; justify-content: center; }
        ${component.css || ''}
    </style>${component.html || ''}`;
    return frame;
}

function createField(labelText, control) {
    const label = document.createElement('label');
    label.className = 'admin-field';
    label.append(labelText, control);
    return label;
}

function createButton(text, className, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = text;
    button.addEventListener('click', onClick);
    return button;
}

function createPendingCard(component) {
    const name = document.createElement('h3');
    name.textContent = component.name;

    const category = document.createElement('select');
    category.className = 'admin-select';
    CATEGORIES.forEach(value => {
        category.add(new Option(value[0].toUpperCase() + value.slice(1), value));
    });
    category.value = CATEGORIES.includes(component.category) ? component.category : 'other';

    const tags = document.createElement('input');
    tags.type = 'text';
    tags.className = 'admin-input';
    tags.placeholder = 'e.g. animated, 3d, glass';
    tags.value = (component.tags || []).join(', ');

    const code = document.createElement('details');
    const codeTitle = document.createElement('summary');
    codeTitle.textContent = 'View code';
    const codeText = document.createElement('pre');
    codeText.textContent = `${component.html || ''}\n\n${component.css || ''}`;
    code.append(codeTitle, codeText);

    const actions = document.createElement('div');
    actions.className = 'pending-actions';
    actions.append(
        createButton('Approve', 'btn-approve', () => approve(component.id, category.value, tags.value)),
        createButton('Reject', 'btn-reject', () => reject(component.id))
    );

    const info = document.createElement('div');
    info.className = 'pending-info';
    info.append(name, createField('Category', category), createField('Tags (comma separated)', tags), code, actions);

    const card = document.createElement('div');
    card.className = 'pending-card';
    card.append(createPreview(component), info);
    return card;
}

// When access rules block a change, the database reports no error and changes no rows
function reportResult({ data, error }, successMessage) {
    if (error) {
        showToast(error.message, 'error');
    } else if (!data.length) {
        showToast('Nothing changed. Check that you are still signed in as an admin.', 'error');
    } else {
        showToast(successMessage, 'success');
        loadPending();
    }
}

async function approve(id, category, tagText) {
    const tags = tagText.split(',').map(tag => tag.trim()).filter(Boolean);
    if (!tags.includes(category)) tags.push(category);

    reportResult(await window.supabaseClient
        .from('components')
        .update({ status: 'approved', category, tags })
        .eq('id', id)
        .select('id'), 'Component approved!');
}

async function reject(id) {
    if (!confirm('Delete this component?')) return;

    reportResult(await window.supabaseClient
        .from('components')
        .delete()
        .eq('id', id)
        .select('id'), 'Component rejected');
}

loginBtn.addEventListener('click', signIn);
logoutBtns.forEach(button => button.addEventListener('click', signOut));
document.getElementById('refreshPending').addEventListener('click', loadPending);
checkAccess();
