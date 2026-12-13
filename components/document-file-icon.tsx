type DocumentFileIconProps = {
  filename?: string;
};

/** File artwork shared wherever a document is represented in the workspace. */
export function DocumentFileIcon({ filename }: DocumentFileIconProps) {
  const isPdf = filename?.toLowerCase().endsWith('.pdf') ?? false;
  return (
    <svg className="document-file-art" viewBox="0 0 100 128" aria-hidden="true" focusable="false">
      <path fill="#ededed" d="M13 3h51l33 33v79a10 10 0 0 1-10 10H13a10 10 0 0 1-10-10V13A10 10 0 0 1 13 3Z" />
      <path fill="#c4c4c4" d="M64 3v25a8 8 0 0 0 8 8h25Z" />
      <path fill="#c4c4c4" d="M16 33h37v4H16zm0 10h67v4H16zm0 9h67v4H16zm30 9h37v4H46z" />
      <path fill={isPdf ? '#bd3535' : '#0066a6'} d="M3 80a8 8 0 0 1 8-8h29a8 8 0 0 1 6 3l3 4h40a8 8 0 0 1 8 8v27a11 11 0 0 1-11 11H14a11 11 0 0 1-11-11Z" />
      <text x="50" y="108" fill="#fff" textAnchor="middle" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="23">{isPdf ? 'PDF' : 'DOC'}</text>
    </svg>
  );
}
