import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Search, User, X } from 'lucide-react';
import { compareClientsByNameDesc, filterClientSuggestions, formatCOP } from '../utils';

export default function ClientAutocomplete({
  clients = [],
  selectedClientId = '',
  onSelect,
  emptyLabel = 'Cliente Mostrador / Datos Manuales',
  placeholder = 'Escribe letras del nombre o teléfono...',
  showBalances = false,
  showSpecialBadge = true,
  compact = false,
  maxSuggestions = 10
}) {
  const containerRef = useRef(null);
  const inputRef = useRef(null);

  const selectedClient = useMemo(
    () => clients.find((c) => c.id === selectedClientId) || null,
    [clients, selectedClientId]
  );

  const [query, setQuery] = useState(selectedClient?.nombre || '');
  const [isOpen, setIsOpen] = useState(false);
  const [showAllBrowse, setShowAllBrowse] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  useEffect(() => {
    setQuery(selectedClient?.nombre || '');
  }, [selectedClientId, selectedClient?.nombre]);

  useEffect(() => {
    const handlePointerDown = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
        setShowAllBrowse(false);
        setActiveIndex(-1);
        setQuery(selectedClient?.nombre || '');
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [selectedClient?.nombre]);

  const trimmedQuery = query.trim();
  const isEditingSelected = Boolean(selectedClient && trimmedQuery === (selectedClient.nombre || '').trim());

  const suggestions = useMemo(() => {
    if (trimmedQuery && !isEditingSelected) {
      return filterClientSuggestions(clients, trimmedQuery, { limit: maxSuggestions });
    }
    if (showAllBrowse) {
      return [...clients].sort(compareClientsByNameDesc);
    }
    return [];
  }, [clients, trimmedQuery, isEditingSelected, showAllBrowse, maxSuggestions]);

  const handleChooseClient = (client) => {
    setIsOpen(false);
    setShowAllBrowse(false);
    setActiveIndex(-1);
    if (!client) {
      setQuery('');
      onSelect('');
      return;
    }
    setQuery(client.nombre || '');
    onSelect(client.id);
  };

  const handleInputChange = (event) => {
    const nextValue = event.target.value;
    setQuery(nextValue);
    setShowAllBrowse(false);
    setActiveIndex(0);
    setIsOpen(true);
    if (!nextValue.trim() && selectedClientId) {
      onSelect('');
    }
  };

  const handleKeyDown = (event) => {
    if (event.key === 'Escape') {
      setIsOpen(false);
      setShowAllBrowse(false);
      setActiveIndex(-1);
      setQuery(selectedClient?.nombre || '');
      return;
    }
    if (!isOpen) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (suggestions.length > 0) {
        setActiveIndex((prev) => (prev + 1) % suggestions.length);
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (suggestions.length > 0) {
        setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
      }
    } else if (event.key === 'Enter' && activeIndex >= 0 && suggestions[activeIndex]) {
      event.preventDefault();
      handleChooseClient(suggestions[activeIndex]);
    }
  };

  const inputPadding = compact ? 'pl-8 pr-8 py-2 text-xs' : 'pl-9 pr-9 py-2.5 text-sm';

  return (
    <div ref={containerRef} className="relative">
      <div className="relative flex items-center">
        <Search
          className={`absolute left-3 text-slate-400 pointer-events-none ${
            compact ? 'w-3.5 h-3.5' : 'w-4 h-4'
          }`}
        />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={handleInputChange}
          onFocus={() => {
            setIsOpen(true);
            if (selectedClient) {
              inputRef.current?.select();
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          aria-expanded={isOpen}
          aria-autocomplete="list"
          className={`w-full ${inputPadding} bg-[#161a38] border ${
            selectedClient ? 'border-emerald-500/45' : 'border-purple-500/25'
          } focus:border-purple-400 focus:outline-none rounded-xl text-white placeholder-slate-500 transition`}
        />
        {(query || selectedClientId) && (
          <button
            type="button"
            onClick={() => {
              handleChooseClient(null);
              inputRef.current?.focus();
            }}
            title="Cambiar a cliente manual / limpiar búsqueda"
            className="absolute right-2.5 p-1 text-slate-400 hover:text-white rounded-md transition"
          >
            <X className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
          </button>
        )}
      </div>

      {!isOpen && !selectedClient && (
        <p className="mt-1 text-[11px] text-slate-500">
          Modo actual: <span className="text-slate-300 font-medium">{emptyLabel}</span>
        </p>
      )}

      {isOpen && (
        <div className="absolute z-40 mt-1.5 w-full bg-[#131736] border border-purple-500/35 rounded-xl shadow-2xl overflow-hidden">
          {selectedClient && (
            <button
              type="button"
              onClick={() => handleChooseClient(null)}
              className="w-full text-left px-3 py-2 text-xs text-slate-300 hover:bg-purple-600/20 border-b border-purple-500/15 flex items-center gap-2 transition"
            >
              <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="truncate">{emptyLabel}</span>
            </button>
          )}

          {(!trimmedQuery || isEditingSelected) && !showAllBrowse ? (
            <div className="p-3 space-y-2 text-xs text-slate-400">
              <p>Escribe las primeras letras del nombre o teléfono para ver sugerencias.</p>
              {clients.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setShowAllBrowse(true);
                    setActiveIndex(0);
                  }}
                  className="text-[11px] font-semibold text-purple-300 hover:text-purple-200 underline underline-offset-2"
                >
                  Ver listado ordenado Z–A ({clients.length})
                </button>
              )}
            </div>
          ) : suggestions.length === 0 ? (
            <div className="p-3 text-xs text-slate-400">
              No hay coincidencias para &quot;{trimmedQuery}&quot;. Puedes ingresarlo como{' '}
              <span className="text-slate-200 font-semibold">{emptyLabel}</span>.
            </div>
          ) : (
            <ul className="max-h-60 overflow-y-auto divide-y divide-purple-500/10">
              {suggestions.map((c, idx) => {
                const isSelected = c.id === selectedClientId;
                const isHighlighted = idx === activeIndex;
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleChooseClient(c)}
                      className={`w-full text-left px-3 py-2.5 flex items-start justify-between gap-2 transition ${
                        isHighlighted
                          ? 'bg-purple-600/30 text-white'
                          : 'hover:bg-[#1a1f47] text-slate-200'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-xs sm:text-sm text-white truncate">
                            {c.nombre}
                          </span>
                          {showSpecialBadge && c.tarifaTipo === 'Especial' && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                              ★ -{c.descuentoFijo}%
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 flex items-center gap-2 flex-wrap mt-0.5">
                          {c.telefono && <span>{c.telefono}</span>}
                          {showBalances && (
                            <>
                              <span className="text-purple-300">CxC: {formatCOP(c.saldoCxC || 0)}</span>
                              {Number(c.saldoAFavor) > 0 && (
                                <span className="text-emerald-400">
                                  Favor: {formatCOP(c.saldoAFavor)}
                                </span>
                              )}
                            </>
                          )}
                          {!showBalances && Number(c.saldoAFavor) > 0 && (
                            <span className="text-emerald-400 font-semibold">
                              Saldo a favor: {formatCOP(c.saldoAFavor)}
                            </span>
                          )}
                        </div>
                      </div>
                      {isSelected && <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
