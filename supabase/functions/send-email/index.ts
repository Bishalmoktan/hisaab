import { serve } from "https://deno.land/std/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
serve(async (req)=>{
  const { expenseId } = await req.json();
  const supabase = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  // Fetch expense and splits
  const { data: expense } = await supabase.from("expenses").select("*, payer:users!expenses_paid_by_fkey(id, email, name)").eq("id", expenseId).single();
  const { data: splits } = await supabase.from("expense_splits").select("amount_owed, user:users(id, email, name)").eq("expense_id", expenseId);
  const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
  const tasks = (splits ?? []).filter((s)=>s.user.id !== expense.paid_by).map(async (s)=>{
    const htmlContent = `
      <!DOCTYPE html>
      <html>
        <body style="margin: 0; padding: 20px; font-family: sans-serif; color: #333;">
          <div style="max-width: 600px; margin: 0 auto; border: 1px solid #eee; border-radius: 8px; overflow: hidden;">
            <div style="background-color: #3b66f1; padding: 20px; text-align: center;">
              <h1 style="color: white; margin: 0; font-size: 24px;">Hisaab</h1>
            </div>
            <div style="padding: 30px; line-height: 1.6;">
              <p>Hi ${s.user.name},</p>
              <p>
                You have a pending amount of <strong>Rs.${s.amount_owed.toFixed(2)}</strong> 
                that is due on <strong>${expense.date}</strong>. 
                Please make sure to settle it to <strong>${expense.payer.name}</strong> 
                by the due date to avoid any inconvenience.
              </p>
              <p>Best,<br/>Hisaab</p>
            </div>
            <div style="padding: 20px; border-top: 1px solid #eee; font-size: 12px; color: #888;">
              Kathmandu, Nepal
            </div>
          </div>
        </body>
      </html>
    `;
    return fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${RESEND_API_KEY}`
      },
      body: JSON.stringify({
        from: "Hisaab <noreply@bisaric.com>",
        to: [
          s.user.email
        ],
        subject: "Pending Payment Reminder",
        html: htmlContent
      })
    });
  });
  const NEXT_APP_URL = Deno.env.get("NEXT_APP_URL");
  const INTERNAL_API_SECRET = Deno.env.get("INTERNAL_API_SECRET");
  const pushTasks = (splits ?? []).filter((s)=>s.user.id !== expense.paid_by).map(async (s)=>{
    const url = `${NEXT_APP_URL}/api/push/send`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${INTERNAL_API_SECRET}`
      },
      body: JSON.stringify({
        userId: s.user.id,
        title: "New Expense Added",
        body: `${expense.payer.name} added "${expense.title}" — you owe Rs.${s.amount_owed.toFixed(2)}`,
        url: `/groups/${expense.group_id}`
      })
    });
    const body = await res.text();
  });
  await Promise.allSettled([
    ...tasks,
    ...pushTasks
  ]);
  return new Response(JSON.stringify({
    success: true
  }), {
    status: 200
  });
});
