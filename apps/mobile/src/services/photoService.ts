import { getMobileSupabaseClient } from './supabase.js';

export interface PhotoUploadResult {
  success: boolean;
  photoUrl?: string | null;
  message?: string;
  error?: string;
}

export class PhotoService {
  private static instance: PhotoService;

  public static getInstance(): PhotoService {
    if (!PhotoService.instance) {
      PhotoService.instance = new PhotoService();
    }
    return PhotoService.instance;
  }

  /**
   * Abre o seletor nativo da galeria de fotos do dispositivo (Android / iOS)
   */
  async pickImageFromGallery(): Promise<{ uri: string; mimeType: string } | null> {
    try {
      const ImagePicker = await import('expo-image-picker');
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        throw new Error('Permissão de acesso à galeria de fotos foi negada.');
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return null;
      }

      const asset = result.assets[0];
      return {
        uri: asset.uri,
        mimeType: asset.mimeType || 'image/jpeg',
      };
    } catch (err: any) {
      if (err.message && err.message.includes('Permissão')) {
        throw err;
      }
      throw new Error(err.message || 'Falha ao selecionar imagem da galeria.');
    }
  }

  /**
   * Abre a câmera nativa do dispositivo para tirar foto (Android / iOS)
   */
  async takePhotoWithCamera(): Promise<{ uri: string; mimeType: string } | null> {
    try {
      const ImagePicker = await import('expo-image-picker');
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        throw new Error('Permissão de acesso à câmera foi negada.');
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return null;
      }

      const asset = result.assets[0];
      return {
        uri: asset.uri,
        mimeType: asset.mimeType || 'image/jpeg',
      };
    } catch (err: any) {
      if (err.message && err.message.includes('Permissão')) {
        throw err;
      }
      throw new Error(err.message || 'Falha ao capturar foto com a câmera.');
    }
  }

  /**
   * Obtém URL assinada para visualização segura da foto privada da igreja
   */
  async getSignedPhotoUrl(photoPath: string | null | undefined): Promise<string | null> {
    if (!photoPath) return null;
    if (photoPath.startsWith('http://') || photoPath.startsWith('https://')) {
      return photoPath;
    }

    try {
      const supabase = getMobileSupabaseClient();
      const { data, error } = await supabase.storage
        .from('profile-photos')
        .createSignedUrl(photoPath, 3600);

      if (error || !data?.signedUrl) {
        return null;
      }
      return data.signedUrl;
    } catch {
      return null;
    }
  }

  /**
   * Remove a foto de perfil da pessoa na igreja
   */
  async removePhoto(personId: string, churchId: string, expectedPhotoUrl?: string | null): Promise<PhotoUploadResult> {
    const supabase = getMobileSupabaseClient();

    try {
      const { error: rpcError } = await supabase.rpc('remove_profile_photo', {
        p_church_id: churchId,
        p_person_id: personId,
        p_expected_photo: expectedPhotoUrl || null,
      });

      if (rpcError) {
        // Fallback direto na tabela people caso a RPC não esteja disponível
        const { error: updateError } = await supabase
          .from('people')
          .update({ photo_url: null })
          .eq('id', personId)
          .eq('church_id', churchId);

        if (updateError) {
          return {
            success: false,
            error: updateError.message || 'Falha ao remover foto de perfil.',
          };
        }
      }

      return {
        success: true,
        photoUrl: null,
        message: 'Foto removida com sucesso.',
      };
    } catch (err: any) {
      return {
        success: false,
        error: err.message || 'Erro de conexão ao remover foto.',
      };
    }
  }

  /**
   * Atualiza ou remove a foto vinculada
   */
  async updatePersonPhoto(
    personId: string,
    churchId: string,
    newPhotoPathOrUrl: string | null
  ): Promise<PhotoUploadResult> {
    const supabase = getMobileSupabaseClient();

    try {
      if (!newPhotoPathOrUrl) {
        return this.removePhoto(personId, churchId);
      }

      const { error } = await supabase
        .from('people')
        .update({ photo_url: newPhotoPathOrUrl })
        .eq('id', personId)
        .eq('church_id', churchId);

      if (error) {
        return {
          success: false,
          error: error.message || 'Não foi possível atualizar a foto de perfil.',
        };
      }

      const signedUrl = await this.getSignedPhotoUrl(newPhotoPathOrUrl);

      return {
        success: true,
        photoUrl: signedUrl || newPhotoPathOrUrl,
        message: 'Foto de perfil atualizada com sucesso.',
      };
    } catch (err: any) {
      return {
        success: false,
        error: err.message || 'Erro de rede ao salvar foto.',
      };
    }
  }
}

export const photoService = PhotoService.getInstance();
