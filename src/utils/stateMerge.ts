import {
  AppState,
  Box,
  BoxExpense,
  ClientRecord,
  DeletedRegistry,
  PaymentRecord,
  Product,
  Sale,
} from '../types/inventory';
import { recalculateSale, syncProductsAndSales } from './businessRules';

function ts(iso: string | undefined): number {
  if (!iso) return 0;
  const n = Date.parse(iso);
  return Number.isFinite(n) ? n : 0;
}

function mergeExpenses(local: BoxExpense[] = [], remote: BoxExpense[] = []): BoxExpense[] {
  const map = new Map<string, BoxExpense>();
  for (const e of remote) map.set(e.id, e);
  for (const e of local) map.set(e.id, e);
  return Array.from(map.values()).sort((a, b) => a.fecha.localeCompare(b.fecha));
}

function mergeAbonos(
  local: PaymentRecord[],
  remote: PaymentRecord[],
  deletedPayments: Set<string>
): PaymentRecord[] {
  const map = new Map<string, PaymentRecord>();
  // Union of all non-deleted payment records by ID so concurrent payments from User 1 & User 2 are never lost
  for (const a of remote) {
    if (!deletedPayments.has(a.id)) map.set(a.id, a);
  }
  for (const a of local) {
    if (!deletedPayments.has(a.id)) map.set(a.id, a);
  }
  return Array.from(map.values()).sort((a, b) => a.fecha.localeCompare(b.fecha));
}

function mergeDeleted(a?: DeletedRegistry, b?: DeletedRegistry): DeletedRegistry {
  return {
    boxes: Array.from(new Set([...(a?.boxes ?? []), ...(b?.boxes ?? [])])).slice(-200),
    products: Array.from(new Set([...(a?.products ?? []), ...(b?.products ?? [])])).slice(-500),
    sales: Array.from(new Set([...(a?.sales ?? []), ...(b?.sales ?? [])])).slice(-300),
    payments: Array.from(new Set([...(a?.payments ?? []), ...(b?.payments ?? [])])).slice(-400),
    clients: Array.from(new Set([...(a?.clients ?? []), ...(b?.clients ?? [])])).slice(-300),
  };
}

/**
 * Smart record-level merge between local state and remote Google Drive state.
 * Prevents overwriting concurrent edits when 2 users (e.g. Roberto & Goldien)
 * record sales, abonos, or product edits on different devices around the same time.
 */
export function mergeAppStates(
  local: AppState,
  remote: AppState
): { merged: AppState; hadRemoteChanges: boolean; localAheadOfRemote: boolean } {
  const deleted = mergeDeleted(local.deletedIds, remote.deletedIds);
  const delBoxes = new Set(deleted.boxes);
  const delProducts = new Set(deleted.products);
  const delSales = new Set(deleted.sales);
  const delPayments = new Set(deleted.payments ?? []);
  const delClients = new Set(deleted.clients ?? []);

  let hadRemoteChanges = false;
  let localAheadOfRemote = false;

  // Check if local deleted items that still exist in remote
  if (
    (remote.sales ?? []).some((rs) => delSales.has(rs.id)) ||
    (remote.products ?? []).some((rp) => delProducts.has(rp.id)) ||
    (remote.boxes ?? []).some((rb) => delBoxes.has(rb.id))
  ) {
    localAheadOfRemote = true;
  }

  // 1. Merge Boxes by ID
  const boxMap = new Map<string, Box>();
  for (const rb of remote.boxes ?? []) {
    if (!delBoxes.has(rb.id)) boxMap.set(rb.id, rb);
  }
  for (const lb of local.boxes ?? []) {
    if (delBoxes.has(lb.id)) continue;
    const existing = boxMap.get(lb.id);
    if (!existing) {
      boxMap.set(lb.id, lb);
    } else {
      const remoteNewer = ts(existing.updatedAt) > ts(lb.updatedAt);
      if (remoteNewer) hadRemoteChanges = true;
      const winner = remoteNewer ? existing : lb;
      boxMap.set(lb.id, {
        ...winner,
        gastosAdicionales: mergeExpenses(lb.gastosAdicionales, existing.gastosAdicionales),
      });
    }
  }
  // Check if remote introduced boxes not in local
  for (const rb of remote.boxes ?? []) {
    if (!delBoxes.has(rb.id) && !local.boxes.some((lb) => lb.id === rb.id)) {
      hadRemoteChanges = true;
    }
  }

  // 2. Merge Products by ID
  const prodMap = new Map<string, Product>();
  for (const rp of remote.products ?? []) {
    if (!delProducts.has(rp.id)) prodMap.set(rp.id, rp);
  }
  for (const lp of local.products ?? []) {
    if (delProducts.has(lp.id)) continue;
    const existing = prodMap.get(lp.id);
    if (!existing) {
      prodMap.set(lp.id, lp);
    } else {
      const remoteNewer = ts(existing.updatedAt) > ts(lp.updatedAt);
      if (remoteNewer) {
        hadRemoteChanges = true;
        prodMap.set(lp.id, existing);
      } else {
        prodMap.set(lp.id, lp);
      }
    }
  }
  for (const rp of remote.products ?? []) {
    if (!delProducts.has(rp.id) && !local.products.some((lp) => lp.id === rp.id)) {
      hadRemoteChanges = true;
    }
  }

  // 3. Merge Sales & union Abonos by ID
  const saleMap = new Map<string, Sale>();
  for (const rs of remote.sales ?? []) {
    if (!delSales.has(rs.id)) saleMap.set(rs.id, rs);
  }
  for (const ls of local.sales ?? []) {
    if (delSales.has(ls.id)) continue;
    const existing = saleMap.get(ls.id);
    if (!existing) {
      localAheadOfRemote = true;
      saleMap.set(ls.id, ls);
    } else {
      const localNewer = ts(ls.updatedAt) > ts(existing.updatedAt);
      const remoteNewer = ts(existing.updatedAt) > ts(ls.updatedAt);
      if (remoteNewer || existing.abonos.length > ls.abonos.length) {
        hadRemoteChanges = true;
      }
      if (localNewer || ls.abonos.length > existing.abonos.length) {
        localAheadOfRemote = true;
      }
      const winner = remoteNewer ? existing : ls;
      const combinedAbonos = remoteNewer
        ? mergeAbonos(existing.abonos, ls.abonos, delPayments)
        : mergeAbonos(ls.abonos, existing.abonos, delPayments);
      if (combinedAbonos.length !== existing.abonos.length) {
        localAheadOfRemote = true;
      }
      saleMap.set(
        ls.id,
        recalculateSale({
          ...winner,
          abonos: combinedAbonos,
        })
      );
    }
  }
  for (const rs of remote.sales ?? []) {
    if (!delSales.has(rs.id) && !local.sales.some((ls) => ls.id === rs.id)) {
      hadRemoteChanges = true;
    }
  }

  const synced = syncProductsAndSales(Array.from(prodMap.values()), Array.from(saleMap.values()));

  // 4. Merge Clients directory by ID
  const clientMap = new Map<string, ClientRecord>();
  for (const rc of remote.clients ?? []) {
    if (!delClients.has(rc.id)) clientMap.set(rc.id, rc);
  }
  for (const lc of local.clients ?? []) {
    if (delClients.has(lc.id)) continue;
    const existing = clientMap.get(lc.id);
    if (!existing) {
      localAheadOfRemote = true;
      clientMap.set(lc.id, lc);
    } else {
      const remoteNewer = ts(existing.updatedAt) > ts(lc.updatedAt);
      if (remoteNewer) {
        hadRemoteChanges = true;
        clientMap.set(lc.id, existing);
      } else {
        if (ts(lc.updatedAt) > ts(existing.updatedAt)) localAheadOfRemote = true;
        clientMap.set(lc.id, lc);
      }
    }
  }

  // Merge paymentQrs metadata by id
  const qrMap = new Map(
    (remote.cloudConfig?.paymentQrs ?? []).map((q) => [q.id, q])
  );
  for (const lq of local.cloudConfig?.paymentQrs ?? []) {
    qrMap.set(lq.id, lq);
  }

  const merged: AppState = {
    ...local,
    boxes: Array.from(boxMap.values()),
    products: synced.products,
    sales: synced.sales,
    clients: Array.from(clientMap.values()),
    deletedIds: deleted,
    cajas2PlusResetV1Done: Boolean(local.cajas2PlusResetV1Done || remote.cajas2PlusResetV1Done),
    cloudConfig: {
      ...local.cloudConfig,
      spreadsheetId: local.cloudConfig.spreadsheetId || remote.cloudConfig?.spreadsheetId || '',
      whatsappNumber: local.cloudConfig.whatsappNumber || remote.cloudConfig?.whatsappNumber || '',
      paymentQrs: Array.from(qrMap.values()),
    },
  };

  // Also detect if local has products or boxes newer/missing in remote
  for (const lp of local.products ?? []) {
    if (delProducts.has(lp.id)) continue;
    const rp = (remote.products ?? []).find((x) => x.id === lp.id);
    if (!rp || ts(lp.updatedAt) > ts(rp.updatedAt)) {
      localAheadOfRemote = true;
      break;
    }
  }
  for (const lb of local.boxes ?? []) {
    if (delBoxes.has(lb.id)) continue;
    const rb = (remote.boxes ?? []).find((x) => x.id === lb.id);
    if (!rb || ts(lb.updatedAt) > ts(rb.updatedAt)) {
      localAheadOfRemote = true;
      break;
    }
  }

  return { merged, hadRemoteChanges, localAheadOfRemote };
}
