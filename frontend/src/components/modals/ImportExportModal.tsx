import React, { useEffect, useMemo, useRef, useState } from 'react';
import { TuringMachine, NodeLayout } from '../../types';
import {
  MAX_IMPORT_JSON_BYTES,
  areEnvelopesEqual,
  parseAndValidateImportJson,
  serializeMachineEnvelope,
} from '../../utils/machineJson';
import { X, Copy, Download, Upload, Check, AlertCircle, FileUp, AlertTriangle } from 'lucide-react';

interface ImportExportModalProps {
  machine: TuringMachine;
  layout: Record<string, NodeLayout>;
  isOpen: boolean;
  onClose: () => void;
  onImport: (machine: TuringMachine, layout: Record<string, NodeLayout>) => void;
}

interface PendingImportState {
  machine: TuringMachine;
  layout: Record<string, NodeLayout>;
  layoutProvided: boolean;
  isDuplicate: boolean;
}

export const ImportExportModal: React.FC<ImportExportModalProps> = ({
  machine,
  layout,
  isOpen,
  onClose,
  onImport,
}) => {
  const [activeTab, setActiveTab] = useState<'export' | 'import'>('export');
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const [pendingImport, setPendingImport] = useState<PendingImportState | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) {
      setImportError(null);
      setPendingImport(null);
      setCopyStatus('idle');
    }
  }, [isOpen]);

  const exportJsonString = useMemo(
    () => serializeMachineEnvelope(machine, layout),
    [machine, layout]
  );

  if (!isOpen) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(exportJsonString);
      setCopyStatus('copied');
      setTimeout(() => setCopyStatus('idle'), 2500);
    } catch {
      setCopyStatus('error');
      setTimeout(() => setCopyStatus('idle'), 3000);
    }
  };

  const handleDownload = () => {
    const blob = new Blob([exportJsonString], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `turing_machine_${Date.now()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImportError(null);
    setPendingImport(null);

    if (file.size > MAX_IMPORT_JSON_BYTES) {
      setImportError(
        `File "${file.name}" is too large (${file.size.toLocaleString()} bytes). Maximum permitted size is ${MAX_IMPORT_JSON_BYTES.toLocaleString()} bytes (256 KiB).`
      );
      return;
    }

    try {
      const content = await file.text();
      setImportText(content);
    } catch {
      setImportError(`Failed to read file "${file.name}". Ensure it is a readable UTF-8 JSON file.`);
    }
  };

  const handleValidateImport = () => {
    setImportError(null);
    setPendingImport(null);

    const result = parseAndValidateImportJson(importText);
    if (!result.ok) {
      setImportError(result.error);
      return;
    }

    const isDuplicate = areEnvelopesEqual(
      { machine: result.machine, layout: result.layout },
      { machine, layout }
    );

    setPendingImport({
      machine: result.machine,
      layout: result.layout,
      layoutProvided: result.layoutProvided,
      isDuplicate,
    });
  };

  const handleConfirmImport = () => {
    if (!pendingImport) return;
    onImport(pendingImport.machine, pendingImport.layout);
    setPendingImport(null);
    setImportText('');
    setImportError(null);
    onClose();
  };

  const switchTab = (tab: 'export' | 'import') => {
    setActiveTab(tab);
    setImportError(null);
    setPendingImport(null);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-dialog-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-group">
            <h3 className="modal-title">Machine Persistence (JSON)</h3>
            <span className="modal-schema-tag font-mono">schema_version: 1</span>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Close modal">
            <X size={18} />
          </button>
        </div>

        {/* Tab Selector */}
        <div className="modal-tab-row">
          <button
            type="button"
            className={`modal-tab ${activeTab === 'export' ? 'active' : ''}`}
            onClick={() => switchTab('export')}
          >
            Export Machine
          </button>
          <button
            type="button"
            className={`modal-tab ${activeTab === 'import' ? 'active' : ''}`}
            onClick={() => switchTab('import')}
          >
            Import Machine
          </button>
        </div>

        <div className="modal-body">
          {activeTab === 'export' ? (
            <div className="export-view">
              <p className="modal-instruction">
                Copy the canonical JSON definition below or download as a <code>.json</code> file. Includes reconciled state layout coordinates and deterministic transition rules.
              </p>
              <textarea
                readOnly
                aria-label="Exported machine JSON"
                value={exportJsonString}
                className="json-textarea font-mono"
                rows={12}
              />
              <div className="modal-actions-bar">
                <button type="button" className="btn btn-secondary" onClick={handleCopy}>
                  {copyStatus === 'copied' ? (
                    <>
                      <Check size={14} className="text-success" />
                      <span>Copied to Clipboard!</span>
                    </>
                  ) : copyStatus === 'error' ? (
                    <>
                      <AlertCircle size={14} />
                      <span>Clipboard Unavailable</span>
                    </>
                  ) : (
                    <>
                      <Copy size={14} />
                      <span>Copy JSON</span>
                    </>
                  )}
                </button>
                <button type="button" className="btn btn-primary" onClick={handleDownload}>
                  <Download size={14} />
                  <span>Download File (.json)</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="import-view">
              <p className="modal-instruction">
                Load a <code>.json</code> file or paste a versioned JSON envelope below (<code>"schema_version": 1</code>, max 256 KiB). Validation completes before touching your active workspace.
              </p>

              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleFileUpload}
                style={{ display: 'none' }}
                aria-label="Upload machine JSON file"
              />

              {importError && (
                <div className="modal-error-banner" role="alert">
                  <AlertCircle size={15} />
                  <span>{importError}</span>
                </div>
              )}

              {pendingImport && (
                <div
                  className="modal-error-banner"
                  style={{
                    background: pendingImport.isDuplicate ? '#fef9c3' : '#ecfdf5',
                    borderColor: pendingImport.isDuplicate ? '#eab308' : '#16a34a',
                    color: '#0f172a',
                    flexDirection: 'column',
                    alignItems: 'stretch',
                    gap: '0.5rem',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 600 }}>
                    {pendingImport.isDuplicate ? (
                      <>
                        <AlertTriangle size={15} style={{ color: '#ca8a04' }} />
                        <span>Duplicate Detected: Imported JSON matches your current workspace.</span>
                      </>
                    ) : (
                      <>
                        <Check size={15} style={{ color: '#16a34a' }} />
                        <span>
                          Validated ({pendingImport.machine.states.length} states, {pendingImport.machine.transitions.length} rules,{' '}
                          {pendingImport.layoutProvided ? 'saved layout' : 'auto-generated layout'}). Ready to replace workspace?
                        </span>
                      </>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setPendingImport(null)}
                    >
                      Keep Current Workspace
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={handleConfirmImport}
                    >
                      {pendingImport.isDuplicate ? 'Reload Duplicate' : 'Confirm & Replace Workspace'}
                    </button>
                  </div>
                </div>
              )}

              <textarea
                aria-label="Import machine JSON"
                value={importText}
                onChange={(e) => {
                  setImportText(e.target.value);
                  setImportError(null);
                  setPendingImport(null);
                }}
                placeholder='{\n  "schema_version": 1,\n  "machine": { ... }\n}'
                className="json-textarea font-mono"
                rows={12}
              />
              <div className="modal-actions-bar">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <FileUp size={14} />
                  <span>Load .json File</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setImportText('');
                    setImportError(null);
                    setPendingImport(null);
                  }}
                >
                  Clear
                </button>
                <button type="button" className="btn btn-primary" onClick={handleValidateImport}>
                  <Upload size={14} />
                  <span>Validate &amp; Import</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
