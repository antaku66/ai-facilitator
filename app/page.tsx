import { store } from "@/lib/meeting/store";
import { getMeetingState } from "@/lib/meeting/state";
import { env } from "@/lib/env";
import FacilitatorApp from "@/components/FacilitatorApp";

export const dynamic = "force-dynamic";

// 単一ページ。会議は「現在の1件」のみ(履歴一覧は持たない)。
// 直近の会議があればその phase(live/completed)で復帰、無ければ setup。
export default async function Home() {
  const current = store.getCurrentMeeting();
  const initialState = current ? await getMeetingState(current.id) : null;

  return (
    <FacilitatorApp initialState={initialState} chunkSeconds={env.chunkSeconds()} />
  );
}
