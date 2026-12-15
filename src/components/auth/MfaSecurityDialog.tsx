import React, { useEffect, useState } from "react";
import { ShieldCheck, ShieldAlert, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle
} from "@/components/ui/dialog";
import { supabase } from "@/lib/supabase";
import { generateDbmMfaQrCode } from "@/lib/generateDbmMfaQrCode";

type Enrollment = { id:string; qr:string; secret:string; label:string };
type Verified = { id:string; friendly_name?:string };
const formatError = (error:unknown) =>
  error instanceof Error ? error.message : "Verifikasi keamanan gagal. Coba lagi.";

export const MfaSecurityDialog:React.FC<{
  open:boolean;
  onOpenChange:(value:boolean)=>void;
  onEnrolled?:()=>Promise<void>;
  recoveryMode?:boolean;
}> =
({open,onOpenChange,onEnrolled,recoveryMode=false})=>{
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [error,setError]=useState("");
  const [verified,setVerified]=useState<Verified[]>([]);
  const [enrollment,setEnrollment]=useState<Enrollment|null>(null);
  const [code,setCode]=useState("");

  useEffect(()=>{
    if(!open){
      setEnrollment(null);setCode("");setMessage("");setError("");
      return;
    }
    let active=true;
    setBusy(true);
    void supabase.auth.mfa.listFactors().then(({data,error})=>{
      if(!active)return;
      if(error)throw error;
      setVerified((data?.totp||[]).filter(f=>f.status==="verified").map(f=>({
        id:f.id,friendly_name:f.friendly_name
      })));
    }).catch(err=>{if(active)setError(formatError(err));})
      .finally(()=>{if(active)setBusy(false);});
    return()=>{active=false;};
  },[open]);

  const start = async()=>{
    setBusy(true);setError("");setMessage("");
    try {
      const {data:userData,error:userError}=await supabase.auth.getUser();
      if(userError)throw userError;
      const email=userData.user?.email?.trim().toLowerCase();
      if(!email)throw new Error("Email login tidak ditemukan. Silakan login kembali.");
      const friendlyName=`DBM_${email}`;

      // Remove only abandoned, unverified enrollment attempts for this label.
      const {data:factorList,error:factorError}=await supabase.auth.mfa.listFactors();
      if(factorError)throw factorError;
      for(const pending of (factorList?.all||[]).filter(f=>f.factor_type==="totp"&&f.status==="unverified"&&f.friendly_name===friendlyName)){
        const {error:removeError}=await supabase.auth.mfa.unenroll({factorId:pending.id});
        if(removeError)throw removeError;
      }
      const {data,error}=await supabase.auth.mfa.enroll({
        factorType:"totp",friendlyName
      });
      if(error)throw error;
      if(!data.totp?.uri||!data.totp.secret)
        throw new Error("Data QR MFA tidak tersedia. Coba ulang.");

      const {qr,label}=generateDbmMfaQrCode(data.totp.uri,email,data.totp.secret);
      setEnrollment({id:data.id,qr,secret:data.totp.secret,label});
      setCode("");
    }catch(err){setError(formatError(err));}
    finally{setBusy(false);}
  };

  const verify=async()=>{
    if(!enrollment||!/^[0-9]{6}$/.test(code.trim())){
      setError("Masukkan 6 angka dari aplikasi authenticator.");return;
    }
    setBusy(true);setError("");setMessage("");
    try {
      const {error}=await supabase.auth.mfa.challengeAndVerify({
        factorId:enrollment.id,code:code.trim()
      });
      if(error)throw error;
      setVerified(v=>[...v,{id:enrollment.id,friendly_name:enrollment.label}]);
      setEnrollment(null);setCode("");
      setMessage("MFA berhasil diaktifkan. Login berikutnya memerlukan kode authenticator.");
      // For locked-out administrators, the recovery gate must finish the
      // new AAL2 bootstrap before the application can be shown.
      if(onEnrolled) await onEnrolled();
    }catch(err){setError(formatError(err));}
    finally{setBusy(false);}
  };

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg" onEscapeKeyDown={event=>{if(recoveryMode)event.preventDefault();}} onPointerDownOutside={event=>{if(recoveryMode)event.preventDefault();}}>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-emerald-700"/> Keamanan Akun · Autentikasi Dua Faktor</DialogTitle>
        <DialogDescription>
          Lindungi akun dengan kode enam digit dari aplikasi Google Authenticator.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4 text-sm">
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-blue-900">
          {verified.length>0
            ? <p><strong>MFA aktif.</strong> {verified.length} authenticator terverifikasi pada akun ini.</p>
            : recoveryMode
              ? <p><strong>Aktivasi 2FA wajib.</strong> Demi keamanan data perusahaan, Dashboard Marketing hanya dapat diakses setelah Anda menyelesaikan aktivasi Google Authenticator.</p>
              : <p><strong>2FA belum aktif.</strong> Aktifkan untuk melindungi akun Anda.</p>}
        </div>
        {verified.length===0&&<div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
          <p className="font-semibold text-slate-900">Cara mengaktifkan 2FA (cukup sekali)</p>
          <ol className="list-decimal space-y-2 pl-5 text-slate-700">
            <li>Unduh <strong>Google Authenticator</strong> di HP Anda dari <a className="font-semibold text-blue-700 underline" href="https://play.google.com/store/apps/details?id=com.google.android.apps.authenticator2" target="_blank" rel="noopener noreferrer">Play Store (Android)</a> atau <a className="font-semibold text-blue-700 underline" href="https://apps.apple.com/app/google-authenticator/id388497605" target="_blank" rel="noopener noreferrer">App Store (iPhone)</a>.</li>
            <li>Klik <strong>Aktifkan 2FA</strong> di bawah untuk menampilkan QR.</li>
            <li>Buka Google Authenticator, tekan tombol <strong>+</strong>, lalu pilih <strong>Pindai kode QR</strong>. Jika menggunakan HP yang sama, pilih masukkan kunci penyiapan dan gunakan kode manual di layar.</li>
            <li>Masukkan kode 6 digit yang muncul di aplikasi, lalu klik <strong>Verifikasi &amp; Aktifkan 2FA</strong>. Dashboard terbuka setelah verifikasi berhasil.</li>
          </ol>
          <p className="text-xs text-slate-600">Saat login berikutnya, buka aplikasi dan masukkan kode terbaru. Jangan bagikan QR, kunci penyiapan atau kode 6 digit kepada siapa pun.</p>
        </div>}
        {verified.length>0&&<div className="space-y-1">
          {verified.map(f=><div className="flex items-center gap-2 text-emerald-800" key={f.id}>
            <ShieldCheck className="h-4 w-4"/> {f.friendly_name||"Authenticator terverifikasi"}
          </div>)}
        </div>}
        {enrollment ? <div className="space-y-3">
          <p className="font-semibold">Pindai QR berikut di Google Authenticator.</p>
          <p className="text-xs text-blue-800">Label otomatis di authenticator: <strong>{enrollment.label}</strong></p>
          <img src={enrollment.qr} alt="QR pendaftaran authenticator" className="mx-auto h-52 w-52 rounded-lg border bg-white p-2" />
          <p className="break-all rounded border bg-slate-50 p-2 text-xs">
            Kode manual (simpan rahasia): <strong>{enrollment.secret}</strong>
          </p>
          <p className="font-semibold">Masukkan kode 6 digit yang muncul di aplikasi.</p>
          <Input value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,"").slice(0,6))}
            inputMode="numeric" autoComplete="one-time-code" maxLength={6}
            placeholder="000000" aria-label="Kode authenticator 6 digit" />
          <Button type="button" className="w-full" disabled={busy||code.length!==6} onClick={verify}>
            {busy?<Loader2 className="mr-2 h-4 w-4 animate-spin"/>:null} Verifikasi & Aktifkan 2FA
          </Button>
          <p className="text-xs text-slate-600">
            Supabase tidak menyediakan recovery code. Daftarkan authenticator cadangan setelah yang pertama aktif. Jangan bagikan QR atau kode manual kepada siapa pun.
          </p>
        </div> :
        <Button type="button" variant={verified.length?"outline":"default"} className="w-full" disabled={busy} onClick={start}>
          {busy?<Loader2 className="mr-2 h-4 w-4 animate-spin"/>:null}
          {verified.length?"Tambah authenticator cadangan":"Aktifkan 2FA"}
        </Button>}
        {error&&<p role="alert" className="flex gap-2 rounded-lg bg-red-50 p-3 text-red-700"><ShieldAlert className="h-4 w-4 shrink-0"/>{error}</p>}
        {message&&<p role="status" className="rounded-lg bg-emerald-50 p-3 text-emerald-800">{message}</p>}
        {recoveryMode&&<div className="border-t pt-3 text-xs text-slate-600">
          <p>Jika HP hilang atau Anda tidak dapat melakukan aktivasi, hubungi System Admin untuk bantuan verifikasi identitas dan pemulihan akses.</p>
          <Button type="button" variant="outline" className="mt-3 w-full" disabled={busy} onClick={()=>onOpenChange(false)}>Keluar dari akun</Button>
        </div>}
      </div>
    </DialogContent>
  </Dialog>;
};
