# Add project specific ProGuard rules here.
# By default, the flags in this file are appended to flags specified
# in /usr/local/Cellar/android-sdk/24.3.3/tools/proguard/proguard-android.txt
# You can edit the include path and order by changing the proguardFiles
# directive in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# Add any project specific keep options here:

# ── Turning the invoice into a PDF ───────────────────────────────────────────
# `SrhPdfWriter` subclasses PrintDocumentAdapter's result callbacks, whose
# constructors are package-private, so it has to sit in `android.print` to
# reach them. R8 does not know that and happily renames it to `a.a` — the
# package goes with the name, the constructors become unreachable, and the
# first tap on "Send to customer" throws IllegalAccessError. Only in release:
# debug does not minify, so this cannot be caught by running the debug build.
-keep class android.print.SrhPdfWriter { *; }
-keep class android.print.SrhPdfWriter$** { *; }
-keeppackagenames android.print

# The native module is reached by name from JavaScript through
# NativeModules.HtmlToPdf, so nothing in the app references these the way R8
# traces references.
-keep class com.chaisto.htmlpdf.** { *; }
