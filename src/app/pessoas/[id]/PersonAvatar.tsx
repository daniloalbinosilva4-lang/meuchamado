"use client";

import { useState, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Camera, Trash2, Loader2, Check, X, AlertTriangle } from "lucide-react";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";

type PersonAvatarProps = {
  personId: string;
  fullName: string;
  photoUrl: string | null;
  signedUrl: string | null;
  canEdit: boolean;
};

export function PersonAvatar({
  personId,
  fullName,
  photoUrl,
  signedUrl,
  canEdit,
}: PersonAvatarProps) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [warningMsg, setWarningMsg] = useState<string | null>(null);
  const [imgError, setImgError] = useState(false);

  const [retryCount, setRetryCount] = useState(0);
  const [orphanedUrlToClean, setOrphanedUrlToClean] = useState<string | null>(null);

  // Revoke object URL no unmount para não vazar memória
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);



  const initials = getInitials(fullName);

  // Se houver erro nativo de img ou se não tiver nada para exibir, volta para iniciais.
  const displayUrl = (imgError && !previewUrl) ? null : (previewUrl || signedUrl);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setErrorMsg(null);
    setWarningMsg(null);
    setOrphanedUrlToClean(null);

    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg("A foto não pode ter mais de 5 MB.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    const allowedMimes = ["image/jpeg", "image/png", "image/webp", "image/jpg"];
    if (!allowedMimes.includes(file.type)) {
      setErrorMsg("Apenas JPG, PNG ou WebP são suportados.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    if (previewUrl) URL.revokeObjectURL(previewUrl);

    setSelectedFile(file);
    setPreviewUrl(objectUrl);
    setImgError(false); // reseta erro de load da imagem ao selecionar nova
  };

  const handleCancel = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    // Nao limpa errorMsg aqui, conforme exigência "Não apagar a mensagem de erro ao cancelar o preview."
  };

  const handleSave = async () => {
    if (!selectedFile) return;

    setIsUploading(true);
    setErrorMsg(null);
    setWarningMsg(null);
    setOrphanedUrlToClean(null);

    try {
      const supabase = createBrowserSupabaseClient();

      let ext = 'jpg';
      if (selectedFile.type === 'image/png') ext = 'png';
      else if (selectedFile.type === 'image/webp') ext = 'webp';

      const prepareRes = await fetch(`/api/pessoas/${personId}/photo/prepare`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ext }),
      });
      const prepareData = await prepareRes.json().catch(() => ({}));
      if (!prepareRes.ok) {
        throw new Error(prepareData.message || "Erro ao preparar o upload.");
      }
      const filePath = prepareData.filePath;

      const { error: uploadError } = await supabase.storage
        .from("profile-photos")
        .upload(filePath, selectedFile, { upsert: false });

      if (uploadError) {
        throw new Error("Erro ao enviar o arquivo para o armazenamento.");
      }

      const res = await fetch(`/api/pessoas/${personId}/photo`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filePath,
          expectedPhotoUrl: photoUrl
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.message || "Erro ao confirmar a foto.");
      }

      if (res.status === 207 && data.warning) {
        setWarningMsg(data.warning);
        if (data.orphanedPhotoUrl) setOrphanedUrlToClean(data.orphanedPhotoUrl);
      } else {
        // Mostramos sucesso se tudo deu certo
        const successMsg = document.createElement('div');
        successMsg.innerText = "Foto salva com sucesso!";
        successMsg.setAttribute("role", "status");
        successMsg.className = "sr-only";
        document.body.appendChild(successMsg);
        setTimeout(() => successMsg.remove(), 3000);
      }

      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setSelectedFile(null);
      setPreviewUrl(null);

      router.refresh();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Ocorreu um erro inesperado.");
      handleCancel();
    } finally {
      setIsUploading(false);
    }
  };

  const handleRemove = async () => {
    if (!photoUrl) return;
    if (!confirm("Tem certeza que deseja remover a foto de perfil?")) return;

    setErrorMsg(null);
    setWarningMsg(null);
    setOrphanedUrlToClean(null);
    setIsRemoving(true);

    try {
      const res = await fetch(`/api/pessoas/${personId}/photo`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedPhotoUrl: photoUrl }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.message || "Erro ao remover a foto.");
      }

      if (res.status === 207 && data.warning) {
        setWarningMsg(data.warning);
        if (data.orphanedPhotoUrl) setOrphanedUrlToClean(data.orphanedPhotoUrl);
      }

      handleCancel();
      setImgError(false);
      router.refresh();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Ocorreu um erro inesperado ao remover.");
    } finally {
      setIsRemoving(false);
    }
  };

  const handleCleanOrphan = async () => {
    if (!orphanedUrlToClean) return;
    setIsUploading(true);
    try {
      const res = await fetch(`/api/pessoas/${personId}/photo`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orphanedPhotoUrl: orphanedUrlToClean, expectedPhotoUrl: null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "Erro ao limpar.");

      setWarningMsg(null);
      setOrphanedUrlToClean(null);
      alert("Arquivo órfão limpo com sucesso!");
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Erro interno.");
    } finally {
      setIsUploading(false);
    }
  };

  const isBusy = isUploading || isRemoving;

  return (
    <div className="relative flex flex-col items-center sm:items-start gap-2">
      <div className="group relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-[20px] bg-[#122B4A] text-xl font-black text-white shadow-sm ring-1 ring-black/5">
        {displayUrl ? (
          <Image
            src={displayUrl}
            alt={`Foto de ${fullName}`}
            fill
            className="object-cover"
            unoptimized
            onError={() => {
              if (!selectedFile) {
                if (retryCount < 2) {
                  setRetryCount(prev => prev + 1);
                  router.refresh(); // Tenta renovar a signedUrl no server
                } else {
                  setImgError(true);
                }
              }
            }}
            onLoad={() => {
              setRetryCount(0);
              setImgError(false);
            }}
          />
        ) : (
          <span aria-hidden="true">{initials}</span>
        )}

        {isBusy ? (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/40">
            <Loader2 className="h-6 w-6 animate-spin text-white" aria-label="Carregando" />
          </div>
        ) : null}

        {canEdit && !isBusy && !selectedFile && (
          <button
            type="button"
            className="absolute inset-0 z-10 flex cursor-pointer items-center justify-center bg-black/0 opacity-0 transition-all focus-within:bg-black/40 focus-within:opacity-100 group-hover:bg-black/40 group-hover:opacity-100"
            onClick={() => fileInputRef.current?.click()}
            aria-label={photoUrl ? "Trocar foto de perfil" : "Adicionar foto de perfil"}
            title="Trocar foto"
          >
            <Camera className="h-6 w-6 text-white" aria-hidden="true" />
          </button>
        )}
      </div>

      <input
        type="file"
        ref={fileInputRef}
        accept="image/jpeg, image/png, image/webp"
        className="hidden"
        onChange={handleFileChange}
        disabled={isBusy}
        aria-hidden="true"
        tabIndex={-1}
      />

      {selectedFile && !isBusy && (
        <div className="flex gap-2 mt-1 z-10 relative">
          <button
            type="button"
            onClick={handleSave}
            className="flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-xs font-semibold text-white transition hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-1"
            aria-label="Confirmar nova foto"
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            Salvar
          </button>
          <button
            type="button"
            onClick={handleCancel}
            className="flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-400 focus:ring-offset-1"
            aria-label="Cancelar seleção"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Cancelar
          </button>
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="max-w-[200px] text-xs font-semibold text-red-600 sm:absolute sm:-bottom-8 sm:left-0 sm:whitespace-nowrap bg-white/90 p-1.5 rounded shadow-sm border border-red-100 z-20 flex items-center gap-1">
          <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
          {errorMsg}
        </div>
      )}
      {warningMsg && (
        <div role="alert" className="flex flex-col gap-1 max-w-[200px] text-xs font-semibold text-amber-600 sm:absolute sm:-bottom-auto sm:top-16 sm:left-0 bg-amber-50 p-1.5 rounded shadow-sm border border-amber-200 z-20">
          <div className="flex items-start gap-1">
            <AlertTriangle className="h-3 w-3 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{warningMsg}</span>
          </div>
          {orphanedUrlToClean && (
            <button
              onClick={handleCleanOrphan}
              className="mt-1 w-full text-center rounded bg-amber-200 hover:bg-amber-300 text-amber-800 py-1"
              disabled={isBusy}
            >
              Forçar limpeza do arquivo antigo
            </button>
          )}
        </div>
      )}

      {canEdit && photoUrl && !selectedFile && !isBusy && (
        <button
          type="button"
          onClick={handleRemove}
          className="absolute -right-2 -top-2 z-20 flex h-6 w-6 items-center justify-center rounded-full bg-white text-red-600 shadow-sm ring-1 ring-black/10 transition hover:bg-red-50 hover:text-red-700 focus:outline-none focus:ring-2 focus:ring-red-500"
          title="Remover foto"
          aria-label="Remover foto de perfil"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (parts.length === 0) return "MC";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
