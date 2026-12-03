#!/usr/bin/env python3
"""Build a private single-file Tampermonkey update from trusted local data.

Usage: python3 tampermonkey/build_private_userscript.py SOURCE.user.js PRIVATE.json > /tmp/IMED_Private.user.js
Keep both PRIVATE.json and the generated userscript out of Git.
"""

import hashlib, json, re

def build_private_userscript(source, invoice_keys, supplier_pairs):
    # Pairs are triples [irc, inventoryId, type], strings only. No invoice metadata.
    def once(old,new):
        nonlocal source
        if source.count(old) != 1:
            raise ValueError("Unexpected v2.71 template anchor: " + old[:80])
        source = source.replace(old,new,1)
    pattern = re.compile(r"(?:(?:9[789])|(?:40[01245])|(?:403-[12]))_\d+", re.ASCII)
    if not 1 <= len(invoice_keys) <= 2000 or len(set(invoice_keys)) != len(invoice_keys) or not all(isinstance(k,str) and pattern.fullmatch(k) for k in invoice_keys):
        raise ValueError("Invalid PDF invoice key allowlist")
    types = {}
    conflicts = set()
    for irc, inventory, kind in supplier_pairs:
        if not all(isinstance(x,str) for x in (irc, inventory, kind)) or not re.fullmatch(r"[0-9]{16}", irc) or not re.fullmatch(r"[0-9]{1,14}", inventory) or kind not in ('1','2','3','4','5'):
            raise ValueError("Invalid supplier pair")
        key = irc + "|" + inventory
        if key in types and types[key] != kind:
            conflicts.add(key)
        types[key] = kind
    for key in conflicts:
        types.pop(key, None)
    if not 1 <= len(types) <= 100000:
        raise ValueError("No validated supplier type map")
    payload = {"invoiceKeys":invoice_keys,"types":types}
    data = json.dumps(payload, ensure_ascii=True, separators=(",",":"),sort_keys=True)
    payload["id"] = hashlib.sha256(data.encode("utf-8")).hexdigest()
    literal = json.dumps(payload, ensure_ascii=True, separators=(",",":"),sort_keys=True)
    once("// @version 2.71\n", "// @version 2.71.1\n")
    if source.count("// @updateURL")!=1 or source.count("// @downloadURL")!=1:
        raise ValueError("Expected upstream URLs")
    source=re.sub(r"(?m)^// @(?:updateURL|downloadURL)[^\n]*\n","",source)
    once("  const pageInfo = () => ({", """  // Private, in-memory scope only. No localStorage migration or overwrite.
  const privateBundle = """+literal+""";
  const privateBundleOK = /^[a-f0-9]{64}$/.test(privateBundle.id)
    && Array.isArray(privateBundle.invoiceKeys) && privateBundle.invoiceKeys.length>0
    && privateBundle.invoiceKeys.length<=2000
    && new Set(privateBundle.invoiceKeys).size===privateBundle.invoiceKeys.length
    && privateBundle.invoiceKeys.every(k=>/^(?:9[789]|40[01245]|403-[12])_\\d+$/.test(k))
    && !!privateBundle.types && typeof privateBundle.types==='object'
    && Object.keys(privateBundle.types).length>0 && Object.keys(privateBundle.types).length<=100000
    && Object.entries(privateBundle.types).every(([key,type])=>/^\\d{16}\\|\\d{1,14}$/.test(key)&&/^[1-5]$/.test(type));
  const privatePendingMismatch=()=>Boolean(state?.lines?.length&&state.privateBundleId!==privateBundle.id);
  const privateScopeMessage='پیش‌نویس از بسته دیگری باقی مانده؛ بدون تغییر برای بررسی حفظ شد.';
  const pageInfo = () => ({""")
    once("    if(!correctPage()) {diagnose();fail('Wrong page/context. Select the IMED page in Console context dropdown (top if applicable).');}","""    if(!privateBundleOK)fail('داده داخلی بسته PDF معتبر نیست؛ هیچ عملی انجام نشد.');
    if(privatePendingMismatch())fail(privateScopeMessage);
    if(!correctPage()) {diagnose();fail('Wrong page/context. Select the IMED page in Console context dropdown (top if applicable).');}""")
    once("  const providerData = () => {\n    try { return JSON.parse(localStorage.getItem(PROVIDER_KEY)||'null'); } catch { return null; }\n  };","  const providerData = () => privateBundleOK ? {types:privateBundle.types} : null;")
    once("  const pdfOrder=()=>{try{const x=JSON.parse(localStorage.getItem(PDF_ORDER_KEY)||'[]');return Array.isArray(x)?x:[]}catch{return []}};","  const pdfOrder=()=>privateBundleOK ? privateBundle.invoiceKeys.slice() : [];")
    once("  const priorityQueue=()=>{\n    let entries=[];","  const priorityQueue=()=>{\n    if(!privateBundleOK)return [];\n    let entries=[];")
    once("sourceRowsOmitted:g.rows.length-lines.length};save();return resume();","sourceRowsOmitted:g.rows.length-lines.length,privateBundleId:privateBundle.id};save();return resume();")
    once("  const batchStart=()=>{\n    if(!providerData()", "  const batchStart=()=>{\n    check();\n    if(!providerData()")
    once("const resumed={running:true,stage:'resuming-existing-invoice',","const resumed={running:true,privateBundleId:privateBundle.id,stage:'resuming-existing-invoice',")
    once("const run={running:true,stage:'running',","const run={running:true,privateBundleId:privateBundle.id,stage:'running',")
    once("    const order=pdfOrder();\n    if(!order.length||pendingOutsidePdf(order)){","""    if(!privateBundleOK||b.privateBundleId!==privateBundle.id||privatePendingMismatch()){
      b.running=false;b.stage='private-bundle-scope-blocked';b.lastResult=privateScopeMessage;batchWrite(b);return b;
    }
    const order=pdfOrder();
    if(!order.length||pendingOutsidePdf(order)){""")
    once("    if(batchRead()?.running && state?.lines?.length && state.temporalPolicyVersion===2) {","""    const prior=batchRead();
    if(prior?.running&&(!privateBundleOK||prior.privateBundleId!==privateBundle.id||privatePendingMismatch())){
      console.warn(privateScopeMessage);batchTick();return;
    }
    if(batchRead()?.running && state?.lines?.length && state.temporalPolicyVersion===2) {""")
    once("content.insertBefore(upload,buttons);","// Private PDF order is bundled, not selected from disk.")
    once("content.insertBefore(supplierLabel,buttons);","// Supplier mapping is bundled, not selected from disk.")
    once("output.textContent='آماده بررسی فروش سپیدار';","output.textContent=privateBundleOK?'بسته PDF آماده است؛ برای شروع دکمه شروع را بزنید.':'داده بسته PDF معتبر نیست؛ اجرا متوقف است.';")
    source=source.replace("IMED v2.71 ","IMED v2.71.1 ")
    return source

if __name__ == "__main__":
    import argparse
    import sys
    from pathlib import Path

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", help="v2.71 userscript source")
    parser.add_argument("payload", help="Private JSON with invoiceKeys and supplier.pairs")
    args = parser.parse_args()
    try:
        payload = json.loads(Path(args.payload).read_text(encoding="utf-8"))
        output = build_private_userscript(Path(args.source).read_text(encoding="utf-8"),
                                          payload["invoiceKeys"], payload["supplier"]["pairs"])
    except (OSError, ValueError, KeyError, TypeError) as exc:
        parser.exit(2, f"Build failed: {exc}\n")
    sys.stdout.buffer.write(output.encode("utf-8"))
