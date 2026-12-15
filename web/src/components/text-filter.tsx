import { Field } from './ui';

/**
 * A text filter applied on Enter or when the field loses focus, so typing does not send a
 * request per keystroke. Re-mounts when the URL value changes.
 */
export function TextFilter({
  label,
  value,
  onChange,
  placeholder,
  list,
  className,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  /** Id of a <datalist> with suggestions. */
  list?: string;
  className?: string;
}) {
  return (
    <Field label={label} {...(className !== undefined ? { className } : {})}>
      <input
        key={value}
        defaultValue={value}
        placeholder={placeholder}
        list={list}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onChange(e.currentTarget.value.trim());
        }}
        onBlur={(e) => {
          const v = e.currentTarget.value.trim();
          if (v !== value) onChange(v);
        }}
      />
    </Field>
  );
}
