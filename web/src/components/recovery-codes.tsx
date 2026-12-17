import { useState } from 'react';

/** Groups a base32 secret in fours for typing. */
export function groupSecret(s: string): string {
  return s.replace(/(.{4})/g, '$1 ').trim();
}

/**
 * Recovery codes shown once: the list, Copy all and Download (a text file made in the browser;
 * the codes never go anywhere else).
 */
export function RecoveryCodes({ codes }: { codes: readonly string[] }) {
  const [copied, setCopied] = useState(false);

  const download = (): void => {
    const url = URL.createObjectURL(
      new Blob([`Yuki web recovery codes (each works once)\n\n${codes.join('\n')}\n`], {
        type: 'text/plain',
      }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'yuki-web-recovery-codes.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-3">
      <ol className="grid grid-cols-2 gap-2 font-mono text-sm sm:grid-cols-5">
        {codes.map((c) => (
          <li
            key={c}
            className="rounded-md bg-zinc-100 px-2 py-1.5 text-center select-all dark:bg-zinc-800"
          >
            {c}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn"
          onClick={() => {
            void navigator.clipboard.writeText(codes.join('\n')).then(() => {
              setCopied(true);
            });
          }}
        >
          {copied ? 'Copied' : 'Copy all'}
        </button>
        <button type="button" className="btn" onClick={download}>
          Download
        </button>
      </div>
    </div>
  );
}
