'use strict';

const status = document.getElementById('status');
const signedOut = document.getElementById('signed-out');
const signedIn = document.getElementById('signed-in');
const recovery = document.getElementById('recovery');
const owner = document.getElementById('owner');
const updates = document.getElementById('updates');
const customer = document.getElementById('customer');
const authForm = document.getElementById('auth-form');
const updateForm = document.getElementById('update-form');
const email = document.getElementById('email');
const password = document.getElementById('password');
let generation = 0;
let authEventGeneration = 0;
let recovering = false;
let signingOut = false;

const config = window.PORTAL_CONFIG;
const validEnvironment = config &&
  (config.environment === 'test' || config.environment === 'production');
const validConfig = validEnvironment &&
  typeof config.supabaseUrl === 'string' &&
  config.supabaseUrl.startsWith('https://') &&
  typeof config.supabasePublishableKey === 'string' &&
  config.supabasePublishableKey.trim().length > 0;

if (!window.supabase) {
  status.textContent = 'The login service could not be loaded. Please try again later.';
  signedOut.hidden = true;
} else if (!validConfig) {
  status.textContent = 'The client portal is not configured. Please contact the studio.';
  signedOut.hidden = true;
} else {
  const client = window.supabase.createClient(
    config.supabaseUrl,
    config.supabasePublishableKey,
    { auth: { storage: window.sessionStorage } }
  );
  const portalUrl = config.environment === 'production'
    ? 'https://AB00999.github.io/local-business-website/portal.html'
    : `${location.origin}${location.pathname}`;
  const redirectTo = portalUrl;

  function report(error) {
    status.textContent = error.message || 'Something went wrong. Please try again.';
  }

  function onAsync(element, eventName, handler) {
    element.addEventListener(eventName, (event) => {
      handler(event).catch(report);
    });
  }

  async function loadAccount(session) {
    if (signingOut && session) return;
    const request = ++generation;
    updates.replaceChildren();
    customer.replaceChildren();
    owner.hidden = true;
    signedOut.hidden = !!session || recovering;
    signedIn.hidden = !session || recovering;
    recovery.hidden = !recovering;
    if (!session || recovering) return;

    const [ownerResult, updatesResult] = await Promise.all([
      client.rpc('studio_is_owner'),
      client.from('studio_updates').select('project,message,created_at').order('created_at', { ascending: false })
    ]);
    if (request !== generation) return;
    if (ownerResult.error || updatesResult.error) {
      report(ownerResult.error || updatesResult.error);
      return;
    }

    if (!updatesResult.data.length) updates.textContent = 'No updates yet.';
    for (const update of updatesResult.data) {
      const article = document.createElement('article');
      const heading = document.createElement('h3');
      const date = document.createElement('small');
      const body = document.createElement('p');
      heading.textContent = update.project;
      date.textContent = new Date(update.created_at).toLocaleString();
      body.textContent = update.message;
      article.append(heading, date, body);
      updates.append(article);
    }

    if (ownerResult.data) {
      const result = await client.rpc('studio_customers');
      if (request !== generation) return;
      if (result.error) {
        report(result.error);
        return;
      }
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = 'Choose a confirmed customer';
      customer.append(placeholder);
      for (const user of result.data) {
        const option = document.createElement('option');
        option.value = user.id;
        option.textContent = user.email;
        customer.append(option);
      }
      owner.hidden = false;
    }
  }

  client.auth.onAuthStateChange((event, session) => {
    const currentEvent = ++authEventGeneration;
    if (event === 'PASSWORD_RECOVERY') recovering = true;
    if (event === 'SIGNED_OUT') recovering = false;
    setTimeout(() => {
      if (currentEvent === authEventGeneration && !signingOut) loadAccount(session).catch(report);
    }, 0);
  });

  onAsync(authForm, 'submit', async (event) => {
    event.preventDefault();
    status.textContent = '';
    const { error } = await client.auth.signInWithPassword({ email: email.value, password: password.value });
    if (error) report(error);
    else authForm.reset();
  });

  onAsync(document.getElementById('signup'), 'click', async () => {
    if (!authForm.reportValidity()) return;
    status.textContent = '';
    const { error } = await client.auth.signUp({ email: email.value, password: password.value, options: { emailRedirectTo: redirectTo } });
    if (error) report(error);
    else {
      authForm.reset();
      status.textContent = 'If signup is available, check your email for a confirmation link.';
    }
  });

  onAsync(document.getElementById('forgot'), 'click', async () => {
    if (!email.reportValidity()) return;
    status.textContent = '';
    const { error } = await client.auth.resetPasswordForEmail(email.value, {
      redirectTo
    });
    if (error) report(error);
    else status.textContent = 'If the account exists, check your email for a reset link.';
  });

  onAsync(document.getElementById('recovery-form'), 'submit', async (event) => {
    event.preventDefault();
    const { error } = await client.auth.updateUser({ password: document.getElementById('new-password').value });
    if (error) return report(error);
    document.getElementById('recovery-form').reset();
    recovering = false;
    status.textContent = 'Password updated.';
    const { data, error: sessionError } = await client.auth.getSession();
    if (sessionError) report(sessionError);
    else await loadAccount(data.session);
  });

  onAsync(document.getElementById('signout'), 'click', async () => {
    const button = document.getElementById('signout');
    signingOut = true;
    ++generation;
    ++authEventGeneration;
    button.disabled = true;
    owner.hidden = true;
    updates.replaceChildren();
    customer.replaceChildren();
    updateForm.reset();
    status.textContent = 'Signing out...';
    try {
      const { error } = await client.auth.signOut();
      if (error) {
        status.textContent = 'Sign-out failed. Your session may still be active; please try again.';
      } else {
        signedIn.hidden = true;
        signedOut.hidden = false;
        status.textContent = 'Signed out.';
      }
    } catch (error) {
      status.textContent = `Sign-out failed. Your session may still be active; please try again. ${error.message}`;
    } finally {
      signingOut = false;
      button.disabled = false;
    }
  });

  onAsync(updateForm, 'submit', async (event) => {
    event.preventDefault();
    const button = updateForm.querySelector('button');
    button.disabled = true;
    status.textContent = '';
    try {
      const { error } = await client.from('studio_updates').insert({
        customer_id: customer.value,
        project: document.getElementById('project').value.trim(),
        message: document.getElementById('message').value.trim()
      });
      if (error) return report(error);
      updateForm.reset();
      status.textContent = 'Update posted.';
      const { data, error: sessionError } = await client.auth.getSession();
      if (sessionError) report(sessionError);
      else await loadAccount(data.session);
    } finally {
      button.disabled = false;
    }
  });
}

