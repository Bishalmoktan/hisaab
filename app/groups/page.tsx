import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getUserGroups } from '@/lib/services/groups';
import { CreateGroupModal } from '@/components/groups/create-group-modal';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import Link from 'next/link';
import { Users, ArrowRight, Calendar } from 'lucide-react';
import { format } from 'date-fns';

export default async function GroupsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const groups = await getUserGroups(user.id);

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6 w-full">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Groups
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Manage your shared expense groups and settle balances
          </p>
        </div>
        <div className="shrink-0">
          <CreateGroupModal />
        </div>
      </div>

      {groups.length === 0 ? (
        <Card className="border-2 border-dashed border-slate-200 bg-white/60 shadow-none rounded-xl">
          <CardContent className="p-8 sm:p-14 text-center">
            <div className="w-12 h-12 bg-slate-100 rounded-xl flex items-center justify-center mx-auto mb-3">
              <Users className="w-6 h-6 text-slate-400" />
            </div>
            <h3 className="text-base font-semibold text-slate-900 mb-1">
              No groups yet
            </h3>
            <p className="text-slate-500 text-xs sm:text-sm mb-5 max-w-sm mx-auto">
              Create a group to start splitting expenses with roommates, friends, or travel companions.
            </p>
            <CreateGroupModal />
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {groups.map((group) => {
            const myRole = group.members.find((m) => m.user_id === user.id)?.role;
            return (
              <Link key={group.id} href={`/groups/${group.id}`} className="block group h-full">
                <Card className="surface-card rounded-xl hover:border-slate-300 hover:shadow-md transition-all cursor-pointer h-full">
                  <CardContent className="p-4 sm:p-5 flex flex-col h-full">
                    <div className="flex items-start justify-between mb-3 gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 bg-blue-50 border border-blue-100 rounded-xl flex items-center justify-center text-base font-bold text-blue-700 shrink-0">
                          {group.name[0].toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-semibold text-sm sm:text-base text-slate-900 group-hover:text-blue-700 transition-colors truncate">
                            {group.name}
                          </h3>
                          {myRole === 'admin' && (
                            <Badge
                              variant="secondary"
                              className="text-[11px] font-medium bg-slate-100 text-slate-600 mt-0.5"
                            >
                              Admin
                            </Badge>
                          )}
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-blue-600 group-hover:translate-x-0.5 transition-all mt-1 shrink-0" />
                    </div>

                    <p className="text-xs text-slate-500 mb-4 line-clamp-2 min-h-[2rem]">
                      {group.description || 'Shared group expense ledger'}
                    </p>

                    <div className="flex items-center justify-between text-xs mt-auto pt-3 border-t border-slate-100">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="flex -space-x-1.5">
                          {group.members.slice(0, 4).map((m) => (
                            <Avatar key={m.id} className="w-6 h-6 border-2 border-white">
                              <AvatarImage src={m.user.avatar_url ?? undefined} />
                              <AvatarFallback className="bg-blue-100 text-blue-700 text-[10px] font-semibold">
                                {m.user.name[0].toUpperCase()}
                              </AvatarFallback>
                            </Avatar>
                          ))}
                        </div>
                        <span className="text-slate-500 font-medium truncate">
                          {group.members.length} member{group.members.length !== 1 ? 's' : ''}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 text-slate-400 shrink-0">
                        <Calendar className="w-3 h-3" />
                        <span className="whitespace-nowrap">
                          {format(new Date(group.created_at), 'MMM yyyy')}
                        </span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
