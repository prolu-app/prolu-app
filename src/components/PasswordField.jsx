import { useState } from 'react'
import { IconEye, IconEyeOff } from './Icons.jsx'
import './PasswordField.css'

// Campo de senha com mostrar/ocultar. As props extras (id, autoComplete,
// onBlur, aria-*) são para as telas /entrar e /cadastro; botaoNoTab deixa o
// botão do olho alcançável pelo teclado (padrão: fora do Tab, como sempre foi).
export function PasswordField({
  value, onChange, onKeyDown, placeholder, autoFocus, className = 'modal-input',
  id, name, autoComplete, onBlur, required, botaoNoTab = false,
  'aria-invalid': ariaInvalid, 'aria-describedby': ariaDescribedBy,
}) {
  const [visible, setVisible] = useState(false)

  return (
    <div className="pw-field">
      <input
        id={id}
        name={name}
        className={className}
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
        placeholder={placeholder}
        autoFocus={autoFocus}
        autoComplete={autoComplete}
        required={required}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
      />
      <button
        type="button"
        className="pw-toggle"
        onClick={() => setVisible(v => !v)}
        aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
        aria-pressed={botaoNoTab ? visible : undefined}
        tabIndex={botaoNoTab ? undefined : -1}
      >
        {visible ? <IconEyeOff /> : <IconEye />}
      </button>
    </div>
  )
}
