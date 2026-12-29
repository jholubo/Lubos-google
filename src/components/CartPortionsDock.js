import React, { useState, useEffect, useRef, useMemo } from 'react';
import { X, ChevronUp, ChevronDown } from 'lucide-react';

function DockThumbnailTile({
  item,
  isArmed,
  onTileClick,
}) {
  const [imgError, setImgError] = useState(false);
  const [isPulsing, setIsPulsing] = useState(false);
  const prevBumpSeqRef = useRef(item.bumpSeq);

  useEffect(() => {
    if (item.bumpSeq !== prevBumpSeqRef.current) {
      prevBumpSeqRef.current = item.bumpSeq;
      if (item.bumpDir === 'up') {
        setIsPulsing(false);
        const raf = requestAnimationFrame(() => setIsPulsing(true));
        const t = setTimeout(() => setIsPulsing(false), 280);
        return () => {
          cancelAnimationFrame(raf);
          clearTimeout(t);
        };
      }
    }
    return undefined;
  }, [item.bumpSeq, item.bumpDir]);

  const badgeAnimClass =
    item.bumpDir === 'up'
      ? 'animate-dock-badge-up'
      : item.bumpDir === 'down'
      ? 'animate-dock-badge-down'
      : '';

  const initials = useMemo(() => {
    const words = String(item.name || 'L')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
    return String(item.name || 'LT').slice(0, 2).toUpperCase();
  }, [item.name]);

  return (
    <div
      className={`relative shrink-0 ${
        item.exiting ? 'animate-dock-item-out' : 'animate-dock-item-in'
      }`}
    >
      <button
        type="button"
        onClick={(e) => onTileClick(item.id, e)}
        data-testid={`cart-dock-item-${item.id}`}
        data-armed={isArmed ? 'true' : 'false'}
        aria-label={
          isArmed
            ? `Confirmar eliminar ${item.name} del pedido`
            : `${item.name}: ${item.qty} ${item.qty === 1 ? 'porción' : 'porciones'}. Toca para eliminar`
        }
        title={isArmed ? `Toca de nuevo para quitar ${item.name}` : `${item.name} (${item.qty})`}
        className={`group relative block w-[50px] h-[50px] sm:w-[56px] sm:h-[56px] rounded-xl overflow-hidden transition-transform duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#501122] cursor-pointer active:scale-95 ${
          isArmed
            ? 'border-2 border-[#DC2626]'
            : 'border border-[#501122]/15 hover:border-[#501122]/45 hover:scale-[1.02]'
        }`}
      >
        <div
          className={`w-full h-full bg-gradient-to-br from-[#F5EEB8] to-[#E6D99A] flex items-center justify-center ${
            isPulsing ? 'animate-dock-tile-pulse' : ''
          }`}
        >
          {item.image && !imgError ? (
            <img
              src={item.image}
              alt={item.name}
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className={`w-full h-full object-cover object-center transition-transform duration-200 ${
                isArmed ? 'scale-105' : 'group-hover:scale-105'
              }`}
            />
          ) : (
            <span className="font-heading font-black text-xs sm:text-sm text-[#501122]/80 select-none">
              {initials}
            </span>
          )}
        </div>

        {/* Corner quantity badge seated inside the tile so it never alters outer padding */}
        <span
          key={`badge-${item.id}-${item.bumpSeq}`}
          data-testid={`cart-dock-qty-${item.id}`}
          className={`pointer-events-none select-none absolute top-0.5 right-0.5 z-10 min-w-[18px] h-[18px] sm:min-w-[20px] sm:h-[20px] px-1 rounded-full bg-[#501122] text-[#FBF6CA] shadow-[0_1px_4px_rgba(0,0,0,0.4)] flex items-center justify-center font-heading font-black text-[9.5px] sm:text-[10.5px] leading-none tabular-nums transition-opacity duration-150 ${
            isArmed ? 'opacity-0' : 'opacity-100'
          } ${badgeAnimClass}`}
        >
          {item.qty}
        </span>

        {/* Two-step delete confirmation overlay (1st click arms red + X, 2nd click removes) */}
        {isArmed && (
          <div
            data-testid={`cart-dock-armed-${item.id}`}
            className="animate-dock-delete-overlay absolute inset-0 z-20 bg-[#991B1B]/70 flex items-center justify-center pointer-events-none"
          >
            <X className="animate-dock-delete-x w-6 h-6 sm:w-7 sm:h-7 text-white stroke-[3]" />
          </div>
        )}
      </button>
    </div>
  );
}

export default function CartPortionsDock({
  cart,
  flavors,
  resolveFlavorImage,
  onRemoveFlavor,
  visible,
}) {
  // Keeps insertion order and holds removed items briefly for animated exit
  const [entries, setEntries] = useState([]);
  const [armedId, setArmedId] = useState(null);
  const [canScrollUp, setCanScrollUp] = useState(false);
  const [canScrollDown, setCanScrollDown] = useState(false);

  const dockRef = useRef(null);
  const listRef = useRef(null);
  const exitTimersRef = useRef({});
  const prevCartRef = useRef({});
  const hasInitializedRef = useRef(false);

  useEffect(() => {
    const prevCart = prevCartRef.current || {};
    const flavorById = new Map((flavors || []).map((f) => [String(f.id), f]));
    const activeIds = Object.keys(cart || {}).filter((id) => (cart[id] || 0) > 0);
    const activeSet = new Set(activeIds);

    // Clear pending exit timers if a flavor is re-added mid-exit
    activeIds.forEach((id) => {
      if (exitTimersRef.current[id]) {
        clearTimeout(exitTimersRef.current[id]);
        delete exitTimersRef.current[id];
      }
    });

    setEntries((prev) => {
      const next = [];
      const seen = new Set();

      prev.forEach((entry) => {
        const id = String(entry.id);
        seen.add(id);
        const flavor = flavorById.get(id);
        const qty = cart?.[id] || 0;
        const prevQty = prevCart[id] || 0;

        if (qty > 0) {
          const changed = hasInitializedRef.current && qty !== prevQty;
          next.push({
            ...entry,
            name: flavor?.name || entry.name,
            image: flavor ? resolveFlavorImage(flavor) : entry.image,
            qty,
            exiting: false,
            bumpDir: changed ? (qty > prevQty ? 'up' : 'down') : entry.bumpDir,
            bumpSeq: changed ? entry.bumpSeq + 1 : entry.bumpSeq,
          });
        } else if (!entry.exiting) {
          next.push({
            ...entry,
            exiting: true,
          });
          exitTimersRef.current[id] = setTimeout(() => {
            setEntries((curr) => curr.filter((e) => String(e.id) !== id || !e.exiting));
            delete exitTimersRef.current[id];
          }, 250);
        } else {
          next.push(entry);
        }
      });

      let addedNew = false;
      activeIds.forEach((id) => {
        if (seen.has(String(id))) return;
        const flavor = flavorById.get(String(id));
        if (!flavor) return;
        addedNew = true;
        next.push({
          id: flavor.id,
          name: flavor.name,
          image: resolveFlavorImage(flavor),
          qty: cart[id],
          exiting: false,
          bumpDir: hasInitializedRef.current ? 'up' : null,
          bumpSeq: hasInitializedRef.current ? 1 : 0,
        });
      });

      if (addedNew && listRef.current) {
        requestAnimationFrame(() => {
          listRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        });
      }

      return next;
    });

    if (armedId != null && !activeSet.has(String(armedId))) {
      setArmedId(null);
    }

    prevCartRef.current = { ...(cart || {}) };
    if ((flavors || []).length > 0) {
      hasInitializedRef.current = true;
    }
  }, [cart, flavors, resolveFlavorImage, armedId]);

  useEffect(() => {
    const timers = exitTimersRef.current;
    return () => {
      Object.values(timers).forEach(clearTimeout);
    };
  }, []);

  // Disarm on dock hide, outside click, or Escape key
  useEffect(() => {
    if (!visible) setArmedId(null);
  }, [visible]);

  useEffect(() => {
    if (armedId == null) return;
    const onPointerDown = (e) => {
      if (dockRef.current && !dockRef.current.contains(e.target)) {
        setArmedId(null);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setArmedId(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [armedId]);

  const orderedEntries = useMemo(() => [...entries].reverse(), [entries]);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const checkScroll = () => {
      setCanScrollUp(el.scrollTop > 4);
      setCanScrollDown(el.scrollHeight - el.clientHeight - el.scrollTop > 4);
    };
    checkScroll();
    el.addEventListener('scroll', checkScroll, { passive: true });
    window.addEventListener('resize', checkScroll);
    return () => {
      el.removeEventListener('scroll', checkScroll);
      window.removeEventListener('resize', checkScroll);
    };
  }, [orderedEntries.length, visible]);

  const handleTileClick = (id, e) => {
    if (String(armedId) === String(id)) {
      setArmedId(null);
      onRemoveFlavor?.(id, e);
    } else {
      setArmedId(id);
    }
  };

  const scrollList = (direction) => {
    const el = listRef.current;
    if (!el) return;
    el.scrollBy({ top: direction === 'up' ? -62 : 62, behavior: 'smooth' });
  };

  if (!visible || orderedEntries.length === 0) return null;

  return (
    <div
      ref={dockRef}
      data-testid="cart-portions-dock"
      className="pointer-events-auto relative inline-flex flex-col items-center select-none animate-dock-enter bg-[#FFFEE8]/95 backdrop-blur-md border border-[#501122]/20 rounded-2xl shadow-[0_10px_26px_-6px_rgba(80,17,34,0.32),0_3px_10px_rgba(0,0,0,0.12)] p-1.5"
    >
      {canScrollUp && (
        <button
          type="button"
          onClick={() => scrollList('up')}
          aria-label="Ver porciones anteriores"
          className="w-full h-3.5 flex items-center justify-center text-[#501122]/60 hover:text-[#501122] transition-colors cursor-pointer mb-1"
        >
          <ChevronUp className="w-3.5 h-3.5" />
        </button>
      )}

      <div
        ref={listRef}
        className="flex flex-col gap-1.5 max-h-[186px] sm:max-h-[252px] overflow-y-auto no-scrollbar"
      >
        {orderedEntries.map((item) => (
          <DockThumbnailTile
            key={item.id}
            item={item}
            isArmed={String(armedId) === String(item.id) && !item.exiting}
            onTileClick={handleTileClick}
          />
        ))}
      </div>

      {canScrollDown && (
        <button
          type="button"
          onClick={() => scrollList('down')}
          aria-label="Ver más porciones"
          className="w-full h-3.5 flex items-center justify-center text-[#501122]/60 hover:text-[#501122] transition-colors cursor-pointer mt-1"
        >
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
