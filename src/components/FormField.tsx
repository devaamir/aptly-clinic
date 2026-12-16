import type { FC, InputHTMLAttributes, SelectHTMLAttributes } from 'react'
import { useRef } from 'react'
import arrowDown from '../assets/icons/arrow-down.svg'
import './FormField.css'

interface BaseProps {
  label: string
  showRequired?: boolean
  error?: string
  hint?: string
}

interface InputProps extends BaseProps, InputHTMLAttributes<HTMLInputElement> {
  as?: 'input'
  prefix?: string
  rightIcon?: string
  options?: never
}

interface SelectProps extends BaseProps, SelectHTMLAttributes<HTMLSelectElement> {
  as: 'select'
  options: { label: string; value: string }[]
  prefix?: never
  selectPlaceholder?: string
}

type FormFieldProps = InputProps | SelectProps

const FormField: FC<FormFieldProps> = ({ label, showRequired = true, as, hint, ...props }) => {
  const inputRef = useRef<HTMLInputElement>(null)
  const inputProps = props as InputProps
  const selectPlaceholder = (props as SelectProps).selectPlaceholder ?? 'Select'
  const error = (props as BaseProps).error

  return (
    <div className="form-field">
      <label className="form-field-label">
        {label}{showRequired && <span className="form-field-required"> *</span>}
      </label>
      {as === 'select' ? (
        <div className={`form-field-select-wrap${error ? ' form-field-wrap--error' : ''}`}>
          <select
            className={`form-field-input form-field-select${error ? ' form-field-input--error' : ''}${!(props as SelectHTMLAttributes<HTMLSelectElement>).value ? ' form-field-select--placeholder' : ''}`}
            {...(props as SelectHTMLAttributes<HTMLSelectElement>)}
          >
            <option value="">{selectPlaceholder}</option>
            {(props as SelectProps).options?.map(o => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
          <img src={arrowDown} alt="" className="form-field-arrow" />
        </div>
      ) : (
        <div className={`form-field-input-wrap ${inputProps.prefix ? 'has-prefix' : ''}${error ? ' form-field-wrap--error' : ''}`}>
          {inputProps.prefix && <span className="form-field-prefix">{inputProps.prefix}</span>}
          <input
            ref={inputRef}
            className={`form-field-input${error ? ' form-field-input--error' : ''}${(props as InputHTMLAttributes<HTMLInputElement>).type === 'date' && !(props as InputHTMLAttributes<HTMLInputElement>).value ? ' form-field-input--empty-date' : ''}`}
            {...(props as InputHTMLAttributes<HTMLInputElement>)}
          />
          {inputProps.rightIcon && (
            <img
              src={inputProps.rightIcon}
              alt=""
              className="form-field-right-icon"
              onClick={() => {
                inputRef.current?.focus()
                inputRef.current?.showPicker?.()
              }}
            />
          )}
        </div>
      )}
      {error ? <span className="form-field-error-msg">{error}</span> : hint && <span className="form-field-hint">{hint}</span>}
    </div>
  )
}

export default FormField
