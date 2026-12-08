import { serve } from "https://deno.land/std/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
serve(async (req)=>{
  try {
    const { email, token, invitedBy, groupId } = await req.json();
    const supabase = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
    // Fetch inviter info
    const { data: inviter, error: inviterError } = await supabase.from("users").select("name, email").eq("id", invitedBy).single();
    console.log("inviter: ", inviter);
    if (inviterError || !inviter) {
      return new Response(JSON.stringify({
        error: "Inviter not found"
      }), {
        status: 400
      });
    }
    // Fetch group info
    const { data: group, error: groupError } = await supabase.from("groups").select("name").eq("id", groupId).single();
    console.log('group: ', group);
    if (groupError || !group) {
      return new Response(JSON.stringify({
        error: "Group not found"
      }), {
        status: 400
      });
    }
    const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
    const inviteLink = `https://heesaab.vercel.app/invite/${token}`;
    const htmlContent = `
    <!DOCTYPE html>
    <html>
      <body style="margin: 0; padding: 20px; font-family: sans-serif; color: #333;">
        <div style="max-width: 600px; margin: 0 auto; border: 1px solid #eee; border-radius: 8px; overflow: hidden;">
          
          <div style="background-color: #3b66f1; padding: 20px; text-align: center;">
            <h1 style="color: white; margin: 0; font-size: 24px;">Hisaab</h1>
          </div>

          <div style="padding: 30px; line-height: 1.6;">
            <p>Hi,</p>

            <p>
              <strong>${inviter.name}</strong> (${inviter.email}) 
              has invited you to join the group 
              <strong>${group.name}</strong>.
            </p>

            <p>
              Click the button below to accept the invitation:
            </p>

            <div style="text-align: center; margin: 30px 0;">
              <a 
                href="${inviteLink}" 
                style="background-color: #3b66f1; color: white; padding: 12px 20px; border-radius: 6px; text-decoration: none; font-weight: bold;"
              >
                Join Group
              </a>
            </div>

            <p>
              Or copy and paste this link:
              <br/>
              <a href="${inviteLink}">${inviteLink}</a>
            </p>

            <p>This invite will expire in 7 days.</p>

            <p>Best,<br/>Hisaab</p>
          </div>

          <div style="padding: 20px; border-top: 1px solid #eee; font-size: 12px; color: #888;">
            Kathmandu, Nepal
          </div>

        </div>
      </body>
    </html>
    `;
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${RESEND_API_KEY}`
      },
      body: JSON.stringify({
        from: "Hisaab <noreply@bisaric.com>",
        to: [
          email
        ],
        subject: `You're invited to join ${group.name}`,
        html: htmlContent
      })
    });
    const result = await res.json();
    return new Response(JSON.stringify({
      success: true,
      result
    }), {
      status: 200
    });
  } catch (err) {
    console.error("Invite email error:", err);
    return new Response(JSON.stringify({
      error: "Something went wrong"
    }), {
      status: 500
    });
  }
});
