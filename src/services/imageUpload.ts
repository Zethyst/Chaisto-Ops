import axios from 'axios';
import {
  launchCamera,
  launchImageLibrary,
  ImagePickerResponse,
  MediaType,
} from 'react-native-image-picker';
import { CLOUDINARY_CONFIG } from '../constants';

/**
 * Picking a photo and putting it on Cloudinary, in one place.
 *
 * The profile picture and the product catalogue both do this, and they used to
 * do it differently — the catalogue needs the camera, because a shopkeeper
 * identifies a box of screws by photographing the box on the rack, not by
 * hunting for it in a gallery.
 */

/** Small enough to stay cheap on a shop's data plan, large enough to recognise. */
const PICKER_OPTIONS = {
  mediaType: 'photo' as MediaType,
  quality: 0.7 as const,
  maxWidth: 1200,
  maxHeight: 1200,
  selectionLimit: 1,
};

/**
 * Uploads a local file URI and hands back the hosted URL.
 *
 * @param folder - path under the Cloudinary account, e.g. `daily-reports/products`
 */
export async function uploadToCloudinary(
  uri: string,
  { folder, fileName }: { folder: string; fileName: string },
): Promise<string> {
  const formData = new FormData();
  formData.append('file', { uri, type: 'image/jpeg', name: fileName } as any);
  formData.append('upload_preset', CLOUDINARY_CONFIG.UPLOAD_PRESET);
  formData.append('folder', folder);
  const res = await axios.post(
    `https://api.cloudinary.com/v1_1/${CLOUDINARY_CONFIG.CLOUD_NAME}/image/upload`,
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  );
  return res.data.secure_url;
}

/** The message a failed Cloudinary call deserves, dug out of the axios error. */
export function uploadErrorMessage(err: any): string {
  return err?.response?.data?.error?.message || err?.message || 'Unknown error';
}

/**
 * Reads a picker result. Returns the URI, or `null` when the user backed out —
 * which is not a failure and must not raise anything.
 */
function readPickerResult(
  res: ImagePickerResponse,
  fromCamera: boolean,
  onError: (message: string) => void,
): string | null {
  if (res.didCancel) {
    return null;
  }
  if (res.errorCode) {
    console.error('[Image picker error]', res.errorCode, res.errorMessage);
    if (res.errorCode === 'permission') {
      onError(
        fromCamera
          ? 'Allow camera access in your phone Settings to photograph a product.'
          : 'Allow photo library access in your phone Settings to choose a picture.',
      );
    } else if (res.errorCode === 'camera_unavailable') {
      onError(
        'No camera is available on this device. Choose from the gallery instead.',
      );
    } else {
      onError(
        res.errorMessage || 'Could not open the picker. Please try again.',
      );
    }
    return null;
  }
  const uri = res.assets?.[0]?.uri;
  if (!uri) {
    onError('No picture selected. Please try again.');
    return null;
  }
  return uri;
}

/**
 * Opens the camera or the gallery and hands back the chosen file. `onPicked`
 * never fires if the user backs out.
 *
 * The caller asks for one or the other outright rather than being offered the
 * choice in an alert. On iOS a React Native `Modal` is presented by the view
 * controller of the tree it sits in, and the alert's lives above the
 * navigator — so raised from inside a screen's own sheet it asks the root
 * controller to present a second time, iOS refuses, and nothing appears at
 * all. Two buttons in the sheet avoid the nesting entirely.
 */
export function pickImage(
  source: 'camera' | 'gallery',
  onPicked: (uri: string) => void,
  onError: (message: string) => void,
): void {
  const handle = (res: ImagePickerResponse) => {
    const uri = readPickerResult(res, source === 'camera', onError);
    if (uri) {
      onPicked(uri);
    }
  };

  if (source === 'camera') {
    launchCamera({ ...PICKER_OPTIONS, saveToPhotos: false }, handle);
  } else {
    launchImageLibrary(PICKER_OPTIONS, handle);
  }
}
