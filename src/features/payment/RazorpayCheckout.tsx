import { useRef } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fonts } from '@/lib/fonts';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

export type RazorpayOptions = {
  key: string;
  amount: number;
  currency: string;
  order_id: string;
  name: string;
  description: string;
  theme?: { color: string };
  prefill?: { contact?: string };
};
export type RazorpaySuccess = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };

/** `intent://pay?...#Intent;scheme=upi;package=com.x;end` → `upi://pay?...` */
function intentToUrl(url: string) {
  const m = url.match(/^intent:\/\/(.*)#Intent;(.*)end$/);
  if (!m) return url;
  const scheme = m[2].match(/scheme=([^;]+)/)?.[1];
  return scheme ? `${scheme}://${m[1]}` : url;
}

const html = (o: RazorpayOptions) => `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<script src="https://checkout.razorpay.com/v1/checkout.js"></script></head>
<body style="margin:0;background:transparent">
<script>
  function post(m){ window.ReactNativeWebView.postMessage(JSON.stringify(m)); }
  try {
    var options = ${JSON.stringify(o)};
    options.webview_intent = true;
    options.handler = function (r) { post({ type: 'success', data: r }); };
    options.modal = { ondismiss: function () { post({ type: 'dismiss' }); } };
    var rzp = new Razorpay(options);
    rzp.on('payment.failed', function (e) { post({ type: 'failed', error: (e && e.error && e.error.description) || 'Payment failed' }); });
    rzp.open();
  } catch (e) { post({ type: 'error', error: String(e) }); }
</script></body></html>`;

/**
 * Razorpay Standard Checkout inside a WebView. UPI app links (upi://, intent://, tez://…) are
 * handed to Android so PhonePe / GPay / Paytm open directly.
 */
export function RazorpayCheckout({ options, onResult, summary }: {
  options: RazorpayOptions | null;
  /** Blue bar on top (design): "PlotMitra", the plan and its price */
  summary?: { title: string; amount: string };
  onResult: (r: { ok: true; data: RazorpaySuccess } | { ok: false; cancelled: boolean; error?: string }) => void;
}) {
  // The checkout that already reported its result: each payment gets a new `options` object,
  // so a new checkout starts unfinished without resetting anything during render
  const finishedFor = useRef<RazorpayOptions | null>(null);
  const insets = useSafeAreaInsets();
  if (!options) return null;

  const finish: typeof onResult = (r) => {
    if (finishedFor.current === options) return;
    finishedFor.current = options;
    onResult(r);
  };

  const onMessage = (e: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(e.nativeEvent.data);
      if (msg.type === 'success') finish({ ok: true, data: msg.data });
      else if (msg.type === 'dismiss') finish({ ok: false, cancelled: true });
      else if (msg.type === 'failed' || msg.type === 'error') finish({ ok: false, cancelled: false, error: msg.error });
    } catch { /* ignore */ }
  };

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={() => finish({ ok: false, cancelled: true })}>
      <View style={[s.wrap, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        {/* Design checkout page: blue bar with the plan and price, Razorpay under it, "Cancel payment" at the bottom */}
        <View style={s.bar}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.barName}>PlotMitra</Text>
            <Text style={s.barDesc} numberOfLines={1}>{summary?.title ?? options.description}</Text>
          </View>
          {!!summary?.amount && <Text style={s.barAmt}>{summary.amount}</Text>}
        </View>
        <WebView
          source={{ html: html(options), baseUrl: 'https://plotmitra.geopulsea.com' }}
          onMessage={onMessage}
          javaScriptEnabled
          domStorageEnabled
          setSupportMultipleWindows={false}
          originWhitelist={['*']}
          style={s.web}
          startInLoadingState
          renderLoading={() => <View style={s.loading}><ActivityIndicator size="large" color="#004aad" /></View>}
          onShouldStartLoadWithRequest={(req) => {
            const url = req.url;
            if (/^(https?|about|data|blob):/i.test(url)) return true;
            Linking.openURL(intentToUrl(url)).catch(() => {});
            return false;
          }}
          onError={() => finish({ ok: false, cancelled: false, error: 'Could not load payment gateway. Check your internet and try again.' })}
        />
        <View style={s.foot}>
          <Pressable onPress={() => finish({ ok: false, cancelled: true })}
            style={({ pressed }) => [s.cancel, pressed && { backgroundColor: '#f1f6fd' }]}>
            <Text style={s.cancelText}>Cancel payment</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: '#fff' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16, backgroundColor: '#004aad' },
  barName: { fontSize: 15, fontFamily: fonts.bold, color: '#fff' },
  barDesc: { fontSize: 12, fontFamily: fonts.regular, color: '#fff', opacity: 0.85 },
  barAmt: { fontSize: 18, fontFamily: fonts.extrabold, color: '#fff' },
  web: { flex: 1, backgroundColor: '#fff' },
  foot: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 20 },
  cancel: { height: 48, borderRadius: 12, borderWidth: 1, borderColor: '#cfdcf0', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  cancelText: { fontSize: 14, fontFamily: fonts.bold, color: '#004aad' },
  loading: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
});
