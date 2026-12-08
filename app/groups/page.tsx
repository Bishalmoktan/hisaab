import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getUserGroups } from '@/lib/services/groups';
import { CreateGroupModal } from '@/components/groups/create-group-modal';
import { Card, CardContent } from '@/components/ui/card';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import Link from 'next/link';
import { Users, ArrowRight, Calendar } from 'lucide-react';
import { format } from 'date-fns';
import { cn } from '@/lib/utils';

export default async function GroupsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const groups = await getUserGroups(user.id);

  return (
    <div className="max-w-5xl mx-auto px-5 py-6 lg:px-8 lg:py-8 space-y-6 w-full">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-headline text-[26px] font-semibold leading-[32px] tracking-[-0.4px] text-on-surface">
            Groups
          </h1>
          <p className="text-sm text-on-surface-variant mt-0.5">
            Manage your shared expense groups and settle balances
          </p>
        </div>
        <div className="shrink-0">
          <CreateGroupModal />
        </div>
      </div>

      {groups.length === 0 ? (
        <Card className="border border-dashed border-outline-variant bg-surface-container-lowest shadow-none rounded">
          <CardContent className="p-8 sm:p-14 text-center">
            <div className="w-12 h-12 bg-surface-container rounded-sm flex items-center justify-center mx-auto mb-3">
              <Users className="w-6 h-6 text-on-surface-variant" />
            </div>
            <h3 className="text-base font-semibold text-on-surface mb-1">
              No groups yet
            </h3>
            <p className="text-on-surface-variant text-xs sm:text-sm mb-5 max-w-sm mx-auto">
              Create a group to start splitting expenses with roommates, friends, or travel companions.
            </p>
            <CreateGroupModal />
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {groups.map((group, idx) => {
            const myRole = group.members.find((m) => m.user_id === user.id)?.role;
            return (
              <Link
                key={group.id}
                href={`/groups/${group.id}`}
                prefetch={false}
                className="block h-full bg-surface-container-lowest border border-outline-variant rounded p-5 hover:border-outline hover:-translate-y-0.5 transition-all duration-state-change ease-state-change"
              >
                <div className="flex flex-col h-full">
                  <div className="flex items-start justify-between mb-3 gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={cn(
                          'w-10 h-10 rounded-sm flex items-center justify-center text-base font-headline font-semibold shrink-0',
                          idx === 0
                            ? 'bg-primary-container text-on-primary-container'
                            : 'bg-surface-container text-on-surface'
                        )}
                      >
                        {group.name[0].toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-semibold text-base text-on-surface truncate">
                          {group.name}
                        </h3>
                        {myRole === 'admin' && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-surface-container text-on-surface-variant text-[11px] font-medium mt-0.5">
                            Admin
                          </span>
                        )}
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-on-surface-variant mt-1 shrink-0" />
                  </div>

                  <p className="text-[13px] text-on-surface-variant mb-4 line-clamp-2 min-h-[2.25rem]">
                    {group.description || 'Shared group expense ledger'}
                  </p>

                  <div className="flex items-center justify-between text-xs mt-auto pt-3 border-t border-outline-variant">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="flex -space-x-1.5">
                        {group.members.slice(0, 4).map((m) => (
                          <Avatar key={m.id} className="w-6 h-6 border-2 border-surface-container-lowest">
                            <AvatarImage src={m.user.avatar_url ?? undefined} />
                            <AvatarFallback className="bg-inverse-surface text-inverse-on-surface text-[10px] font-medium">
                              {m.user.name[0].toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                        ))}
                      </div>
                      <span className="text-on-surface-variant font-mono text-xs truncate tabular-nums">
                        {group.members.length} member{group.members.length !== 1 ? 's' : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 text-on-surface-variant font-mono text-xs shrink-0">
                      <Calendar className="w-3 h-3" />
                      <span className="whitespace-nowrap">
                        {format(new Date(group.created_at), 'MMM yyyy')}
                      </span>
                    </div>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
