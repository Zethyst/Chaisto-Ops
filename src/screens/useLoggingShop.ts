import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { RootState } from '../store';
import { authService } from '../services/authService';

type Shop = { id: string; name: string };

/**
 * Resolves which shop an expense or wastage entry is filed against.
 *
 * The account carries a shop, which is the usual case and needs no choosing.
 * A shop list is still fetched so a second branch can be picked when one
 * exists — and so an account with no shop set has something to pick from
 * rather than a save the server will reject.
 */
export function useLoggingShop() {
  const { user } = useSelector((s: RootState) => s.auth);

  const [shops, setShops] = useState<Shop[]>([]);
  const [selectedShopId, setSelectedShopId] = useState<string | null>(user?.shopId ?? null);
  const [loadingShops, setLoadingShops] = useState(true);

  useEffect(() => {
    authService.getShops()
      .then((list) => {
        setShops(list);
        setSelectedShopId((prev) => prev ?? list[0]?.id ?? null);
      })
      .catch(() => { /* surfaced as the "no shop" guard when saving */ })
      .finally(() => setLoadingShops(false));
  }, []);

  return {
    /** True once there is more than one shop to choose between. */
    canPickShop: shops.length > 1,
    shops,
    loadingShops,
    selectedShopId,
    setSelectedShopId,
    /** Blocks a save that would otherwise be rejected by the server */
    missingShopMessage: selectedShopId
      ? null
      : 'No shop set up yet — add one under Shop Details first.',
  };
}
