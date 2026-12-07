import React, { useMemo, useRef, useState } from 'react';

function MultiSelectDropdown({
  label,
  options,
  selectedIds,
  onChange,
  disabled = false,
  searchable = false,
  onOpen,
  loading = false,
  emptyText = 'No options available.',
}) {
  const [query, setQuery] = useState('');
  const detailsRef = useRef(null);

  const selectedSet = useMemo(
    () => new Set((selectedIds || []).map((id) => String(id))),
    [selectedIds]
  );

  const filteredOptions = useMemo(() => {
    if (!searchable || !query.trim()) return options;
    const q = query.trim().toLowerCase();
    return options.filter((option) => String(option.name).toLowerCase().includes(q));
  }, [options, query, searchable]);

  const totalCount = options.length;
  const selectedCount = selectedSet.size;
  const allSelected = totalCount > 0 && selectedCount === totalCount;

  function toggleOption(id) {
    const sid = String(id);
    const next = new Set(selectedSet);
    if (next.has(sid)) next.delete(sid);
    else next.add(sid);
    onChange(Array.from(next));
  }

  // Selects only the currently visible (search-filtered) options, not the
  // full unfiltered list, so "Select all" after a search only picks matches.
  function selectAll() {
    const next = new Set(selectedSet);
    filteredOptions.forEach((option) => next.add(String(option.id)));
    onChange(Array.from(next));
  }

  function clearAll() {
    onChange([]);
  }

  function handleToggle(e) {
    if (onOpen && e.currentTarget.open) onOpen();
  }

  function closeDropdown() {
    if (detailsRef.current) detailsRef.current.open = false;
  }

  const summaryText = allSelected
    ? `All selected (${selectedCount})`
    : selectedCount > 0
    ? `${selectedCount} selected`
    : `Select ${label.toLowerCase()}`;

  return (
    <div className="space-y-1 text-sm">
      <div className="flex items-center justify-between">
        <span className="font-medium text-slate-700">{label}</span>
        <button
          type="button"
          onClick={selectAll}
          disabled={disabled}
          className="text-xs font-medium text-slate-600 hover:text-slate-900 disabled:opacity-50"
        >
          Select all
        </button>
      </div>

      <details ref={detailsRef} className="relative" onToggle={handleToggle}>
        <summary className="cursor-pointer list-none rounded-lg border border-slate-300 px-3 py-2 text-slate-700">
          {summaryText}
        </summary>

        <div className="absolute z-20 mt-2 w-full rounded-lg border border-slate-200 bg-white p-2 shadow-lg">
          <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2">
            <button
              type="button"
              onClick={selectAll}
              disabled={disabled}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 disabled:opacity-50"
            >
              Select all
            </button>
            <button
              type="button"
              onClick={clearAll}
              disabled={disabled}
              className="text-xs font-medium text-slate-500 hover:text-slate-800 disabled:opacity-50"
            >
              Clear
            </button>
          </div>

          {searchable && (
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search..."
              className="mb-2 w-full rounded border border-slate-200 px-2 py-1 text-xs focus:border-sky-500 focus:outline-none"
            />
          )}

          <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
            {loading ? (
              <p className="px-1 py-2 text-xs text-slate-500">Loading…</p>
            ) : filteredOptions.length === 0 ? (
              <p className="px-1 py-2 text-xs text-slate-500">{emptyText}</p>
            ) : (
              filteredOptions.map((option) => {
                const optionId = String(option.id);
                const checked = selectedSet.has(optionId);

                return (
                  <label
                    key={option.id}
                    className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-slate-700 hover:bg-slate-50"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={disabled}
                      onChange={() => toggleOption(option.id)}
                    />
                    <span className="text-sm">{option.name}</span>
                  </label>
                );
              })
            )}
          </div>

          <div className="mt-2 flex justify-end border-t border-slate-100 pt-2">
            <button
              type="button"
              onClick={closeDropdown}
              className="rounded-md bg-slate-900 px-3 py-1 text-xs font-medium text-white hover:bg-slate-800"
            >
              Done
            </button>
          </div>
        </div>
      </details>
    </div>
  );
}

export default MultiSelectDropdown;
