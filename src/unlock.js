const form = document.getElementById('unlock-form'), input = document.getElementById('unlock-input');
const errorBox = document.getElementById('unlock-error');
window.poke.onClearPasswords(() => { input.value = ''; errorBox.textContent = ''; input.focus(); });
form.onsubmit = async event => {
  event.preventDefault();
  const value = input.value;
  input.value = ''; errorBox.textContent = '';
  try { await window.poke.command('password-unlock', value); }
  catch (error) { errorBox.textContent = String(error.message).replace(/^Error invoking remote method '[^']*': (?:Error: )?/, ''); input.focus(); }
};
