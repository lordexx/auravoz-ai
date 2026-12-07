# Reglas ProGuard/R8 para AuraVoz AI Release
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
-keepclassmembers class com.lordexx.auravoz.** {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.lordexx.auravoz.MainActivity { *; }
-keep class com.lordexx.auravoz.MainActivity$AuraVozJsBridge { *; }
-keep class com.lordexx.auravoz.WhatsAppNotificationService { *; }
-keep class com.lordexx.auravoz.WhatsAppNotificationService$CapturedMessage { *; }
-keep class com.lordexx.auravoz.EarphoneForegroundService { *; }
-keep class com.lordexx.auravoz.NeuralButlerTts { *; }

# OkHttp
-dontwarn okhttp3.**
-dontwarn okio.**
-keepnames class okhttp3.internal.publicsuffix.PublicSuffixDatabase
