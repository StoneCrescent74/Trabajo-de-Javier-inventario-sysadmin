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
const loginForm=document.querySelector('form[action="/login"]');
if(loginForm && /^[1-9]\d{0,9}$/.test(params.get('equipo'))) {
  const destination=document.createElement('input');
  destination.type='hidden';
  destination.name='equipo';
  destination.value=params.get('equipo');
  loginForm.append(destination);
}
