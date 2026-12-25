import React, { useRef, useState } from 'react';
import { Check, Copy, Download, HardDriveUpload, Lock } from 'lucide-react';
import { computeFileCid } from '../lib/crypto';
import { formatBytes } from '../lib/seedData';
import { SharedFileItem } from '../lib/types';

interface FilesViewProps {
  files: SharedFileItem[];
  onShareFile: (file: SharedFileItem) => Promise<void>;
  activeRoomId: string;
  currentUserId: string;
  currentUserName: string;
  ratePerMbUsd: number;
}

export const FilesView: React.FC<FilesViewProps> = ({
  files,
  onShareFile,
  activeRoomId,
  currentUserId,
  currentUserName,
  ratePerMbUsd,
}) => {
  const [hashing, setHashing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const totalBytes = files.reduce((sum, f) => sum + f.sizeBytes, 0);
  const totalMb = totalBytes / (1024 * 1024);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setHashing(true);
    try {
      const file = fileList[0];
      const buf = await file.arrayBuffer();
      const cid = await computeFileCid(buf);
      const localUrl = URL.createObjectURL(file);
      await onShareFile({
        id: `file-${Date.now()}`,
        ownerId: currentUserId,
        ownerName: currentUserName,
        cid,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        roomId: activeRoomId,
        encrypted: true,
        createdAt: new Date().toISOString(),
        localUrl,
      });
    } finally {
      setHashing(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const copyCid = (id: string, cid: string) => {
    void navigator.clipboard.writeText(cid);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-8 md:px-10">
      <div className="mx-auto max-w-5xl">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-6" style={{ borderColor: 'var(--kith-border)' }}>
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight">Decentralized Files</h1>
            <p className="mt-1.5 max-w-2xl text-sm" style={{ color: 'var(--kith-text-secondary)' }}>
              Content-addressed SHA-256 file manifests keep storage free on your server while metering every megabyte transferred.
            </p>
          </div>
          <div className="font-mono text-xs" style={{ color: 'var(--kith-text-muted)' }}>
            {totalMb.toFixed(3)} MB shared · est. ${(totalMb * ratePerMbUsd).toFixed(4)} metered
          </div>
        </header>

        <section
          className="mt-7 flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-10 text-center"
          style={{ borderColor: 'var(--kith-border)', background: 'var(--kith-surface)' }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void handleFiles(e.dataTransfer.files);
          }}
        >
          <input ref={inputRef} type="file" onChange={(e) => void handleFiles(e.target.files)} className="hidden" />
          <HardDriveUpload className="mb-3 h-6 w-6" style={{ color: 'var(--kith-accent)' }} />
          <p className="font-display text-sm font-semibold">
            {hashing ? 'Computing SHA-256 content ID…' : 'Drop a file to hash and publish its manifest'}
          </p>
          <p className="mt-1 max-w-md text-xs" style={{ color: 'var(--kith-text-muted)' }}>
            Only the encrypted SHA-256 CID, name, and byte size sync to Firestore—keeping database costs near zero.
          </p>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="mt-4 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap"
            style={{ background: 'var(--kith-accent)', color: 'var(--kith-accent-ink)' }}
          >
            Choose file
          </button>
        </section>

        <section className="mt-8 overflow-x-auto rounded-xl" style={{ background: 'var(--kith-surface)', border: '1px solid var(--kith-border)' }}>
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b text-xs" style={{ borderColor: 'var(--kith-border)', color: 'var(--kith-text-muted)' }}>
                <th className="px-5 py-3 font-medium">File</th>
                <th className="px-5 py-3 font-medium">Content ID (SHA-256)</th>
                <th className="px-5 py-3 text-right font-medium">Size</th>
                <th className="px-5 py-3 font-medium">Shared by</th>
                <th className="px-5 py-3 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody>
              {files.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-xs" style={{ color: 'var(--kith-text-muted)' }}>
                    No files published yet. Share a file here or inside any chat room.
                  </td>
                </tr>
              ) : (
                files.map((f) => (
                  <tr
                    key={f.id}
                    className="border-b text-xs last:border-none"
                    style={{ borderColor: 'var(--kith-border-subtle)' }}
                  >
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2 font-medium" style={{ color: 'var(--kith-text)' }}>
                        <Lock className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--kith-accent)' }} />
                        <span className="max-w-[200px] truncate">{f.fileName}</span>
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <button
                        type="button"
                        onClick={() => copyCid(f.id, f.cid)}
                        className="flex items-center gap-1.5 font-mono text-[11px] hover:underline"
                        style={{ color: 'var(--kith-text-secondary)' }}
                      >
                        <span>{f.cid.slice(0, 22)}…</span>
                        {copiedId === f.id ? <Check className="h-3 w-3" style={{ color: 'var(--kith-accent)' }} /> : <Copy className="h-3 w-3" />}
                      </button>
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono">{formatBytes(f.sizeBytes)}</td>
                    <td className="px-5 py-3.5" style={{ color: 'var(--kith-text-secondary)' }}>{f.ownerName}</td>
                    <td className="px-5 py-3.5 text-right">
                      {f.localUrl ? (
                        <a
                          href={f.localUrl}
                          download={f.fileName}
                          className="inline-flex items-center gap-1 font-medium hover:underline"
                          style={{ color: 'var(--kith-accent)' }}
                        >
                          <Download className="h-3.5 w-3.5" />
                          Download
                        </a>
                      ) : (
                        <span style={{ color: 'var(--kith-text-muted)' }}>CID only</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
};
