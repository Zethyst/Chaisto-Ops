import { NativeModules } from 'react-native';

/**
 * The app's own HTML-to-PDF bridge.
 *
 * Both platforms can already lay a web page onto paper — that is what the
 * print button in a browser does — and this exposes that. It is written in
 * this repo rather than installed because `react-native-html-to-pdf` was
 * rebuilt as a TurboModule extending `BaseReactPackage`, which arrived in
 * React Native 0.74; this app is on 0.73, where the build does not compile.
 *
 * See `android/app/src/main/java/com/chaisto/htmlpdf/HtmlToPdfModule.kt` and
 * `ios/chaisto/HtmlToPdf.m`.
 */
export interface HtmlToPdfOptions {
  html: string;
  /** Without an extension — both sides add `.pdf`. */
  fileName?: string;
}

export interface HtmlToPdfResult {
  /** An absolute path on disk, in the app's cache directory. */
  filePath: string;
  numberOfPages: number;
}

interface HtmlToPdfNative {
  convert(options: HtmlToPdfOptions): Promise<HtmlToPdfResult>;
}

const native: HtmlToPdfNative | undefined = NativeModules.HtmlToPdf;

export function isAvailable(): boolean {
  return !!native;
}

export async function htmlToPdf(options: HtmlToPdfOptions): Promise<HtmlToPdfResult> {
  if (!native) {
    // An app built before this module existed. Callers fall back to the link.
    throw new Error('This build of the app cannot make PDFs.');
  }
  return native.convert(options);
}
