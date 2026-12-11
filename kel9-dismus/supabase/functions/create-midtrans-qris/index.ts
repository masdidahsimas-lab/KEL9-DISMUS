import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const {
      order_id,
      gross_amount,
      customer_name,
      customer_email,
      customer_phone,
    } = await req.json();

    const serverKey = Deno.env.get("MIDTRANS_SERVER_KEY") || "";
    if (!serverKey) {
      throw new Error("MIDTRANS_SERVER_KEY belum diatur di Supabase Secrets.");
    }

    const authHeader = "Basic " + btoa(`${serverKey}:`);

    const response = await fetch(
      "https://app.sandbox.midtrans.com/snap/v1/transactions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: authHeader,
        },
        body: JSON.stringify({
          transaction_details: {
            order_id,
            gross_amount: Math.round(Number(gross_amount)),
          },
          enabled_payments: ["other_qris", "gopay"],
          customer_details: {
            first_name: customer_name,
            email: customer_email,
            phone: customer_phone,
          },
        }),
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(
        data.error_messages?.join(", ") || "Gagal membuat transaksi Midtrans"
      );
    }

    return new Response(
      JSON.stringify({
        token: data.token,
        redirect_url: data.redirect_url,
      }),
      {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      }
    );
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 400,
    });
  }
});