const params = new URLSearchParams(window.location.search);
const feedback = document.querySelector('.feedback');

if (feedback) {
  if (params.has('registered')) {
    feedback.textContent = 'Cuenta creada. Ya puedes iniciar sesión.';
  } else {
    const messages = {
      invalid: 'Revisa el correo y la contraseña. La contraseña debe tener entre 8 y 72 bytes.',
      exists: 'Ya existe una cuenta con ese correo.',
    };
    feedback.textContent = messages[params.get('error')] || '';
  }
}