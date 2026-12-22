'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

type TableName =
  | 'expenses'
  | 'expense_splits'
  | 'partial_payments'
  | 'group_members'
  | 'game_tables'
  | 'game_players'
  | 'game_rounds'
  | 'game_actions'
  | 'game_player_cards';

interface Options {
  table: TableName;
  filter?: string;
}

export function useRealtimeRefresh(options: Options[]) {
  const router = useRouter();
  const optionsKey = JSON.stringify(options);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const parsedOptions: Options[] = JSON.parse(optionsKey);
    const supabase = createClient();

    const scheduleRefresh = () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      timerRef.current = setTimeout(() => {
        router.refresh();
      }, 350);
    };

    const channels = parsedOptions.map(({ table, filter }) => {
      const channel = supabase
        .channel(`realtime-${table}-${filter ?? 'all'}`)
        .on(
          'postgres_changes' as any,
          {
            event: '*',
            schema: 'public',
            table,
            ...(filter ? { filter } : {}),
          },
          scheduleRefresh
        )
        .subscribe();
      return channel;
    });

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      channels.forEach((ch) => supabase.removeChannel(ch));
    };
  }, [router, optionsKey]);
}
