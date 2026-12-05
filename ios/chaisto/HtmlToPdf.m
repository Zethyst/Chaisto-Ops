#import <React/RCTBridgeModule.h>
#import <WebKit/WebKit.h>
#import <UIKit/UIKit.h>

/**
 * Turns the invoice page into a PDF with UIKit's own printing renderer.
 *
 * Written here rather than pulled in, for the same reason as the Android side:
 * `react-native-html-to-pdf` now requires React Native 0.74 and this app is on
 * 0.73. A WKWebView and a UIPrintPageRenderer is the whole job.
 */

@interface HtmlToPdf : NSObject <RCTBridgeModule, WKNavigationDelegate>
@end

/**
 * UIPrintPageRenderer exposes the formatter's paper and printable rect only to
 * subclasses, so paginating a web view means being one.
 */
@interface SRHPrintRenderer : UIPrintPageRenderer
@end

@implementation SRHPrintRenderer
@end

@implementation HtmlToPdf {
  WKWebView *_webView;              // held while the page loads
  RCTPromiseResolveBlock _resolve;
  RCTPromiseRejectBlock _reject;
  NSString *_fileName;
  BOOL _finished;
}

RCT_EXPORT_MODULE();

+ (BOOL)requiresMainQueueSetup { return YES; }

RCT_EXPORT_METHOD(convert:(NSDictionary *)options
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
  NSString *html = options[@"html"];
  if (![html isKindOfClass:[NSString class]] || html.length == 0) {
    reject(@"no_html", @"There was no page to turn into a PDF.", nil);
    return;
  }
  // One conversion at a time: the web view and the promise are instance state.
  if (_webView != nil) {
    reject(@"busy", @"A bill is already being prepared.", nil);
    return;
  }

  NSString *name = options[@"fileName"];
  _fileName = ([name isKindOfClass:[NSString class]] && name.length) ? name : @"document";
  _resolve = resolve;
  _reject = reject;
  _finished = NO;

  dispatch_async(dispatch_get_main_queue(), ^{
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    // The page carries no script of its own once `embed=1` strips the toolbar.
    config.preferences.javaScriptEnabled = NO;

    // A4 at 72dpi, matching the paper the renderer is told to use below.
    self->_webView = [[WKWebView alloc] initWithFrame:CGRectMake(0, 0, 595, 842)
                                        configuration:config];
    self->_webView.navigationDelegate = self;
    [self->_webView loadHTMLString:html baseURL:nil];
  });
}

- (void)webView:(WKWebView *)webView didFinishNavigation:(WKNavigation *)navigation
{
  if (_finished) return;
  _finished = YES;
  // The signature is fetched over the network and may land a beat after the
  // document reports itself done.
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.35 * NSEC_PER_SEC)),
                 dispatch_get_main_queue(), ^{
    [self writePdf];
  });
}

- (void)webView:(WKWebView *)webView didFailNavigation:(WKNavigation *)navigation
          withError:(NSError *)error
{
  if (_finished) return;
  _finished = YES;
  [self failWith:@"load_failed" message:error.localizedDescription];
}

- (void)webView:(WKWebView *)webView didFailProvisionalNavigation:(WKNavigation *)navigation
          withError:(NSError *)error
{
  if (_finished) return;
  _finished = YES;
  [self failWith:@"load_failed" message:error.localizedDescription];
}

- (void)writePdf
{
  @try {
    SRHPrintRenderer *renderer = [SRHPrintRenderer new];
    [renderer addPrintFormatter:_webView.viewPrintFormatter startingAtPageAtIndex:0];

    // A4 at 72dpi. The page's own CSS sets its margins, so the paper and the
    // printable area are the same rect — a second margin here would indent the
    // sheet twice.
    CGRect paper = CGRectMake(0, 0, 595.2, 841.8);
    [renderer setValue:[NSValue valueWithCGRect:paper] forKey:@"paperRect"];
    [renderer setValue:[NSValue valueWithCGRect:paper] forKey:@"printableRect"];

    NSMutableData *pdf = [NSMutableData data];
    UIGraphicsBeginPDFContextToData(pdf, paper, nil);
    NSInteger pages = [renderer numberOfPages];
    for (NSInteger i = 0; i < pages; i++) {
      UIGraphicsBeginPDFPage();
      [renderer drawPageAtIndex:i inRect:UIGraphicsGetPDFContextBounds()];
    }
    UIGraphicsEndPDFContext();

    if (pdf.length == 0) {
      [self failWith:@"empty_pdf" message:@"The PDF came out empty."];
      return;
    }

    // Caches, not Documents: the file is a copy of a bill the server holds, it
    // is handed straight to the share sheet, and iOS may reclaim it afterwards.
    NSString *dir = NSSearchPathForDirectoriesInDomains(
        NSCachesDirectory, NSUserDomainMask, YES).firstObject;
    NSString *path = [dir stringByAppendingPathComponent:
        [NSString stringWithFormat:@"%@.pdf", _fileName]];

    NSError *writeError = nil;
    [pdf writeToFile:path options:NSDataWritingAtomic error:&writeError];
    if (writeError) {
      [self failWith:@"write_failed" message:writeError.localizedDescription];
      return;
    }

    RCTPromiseResolveBlock resolve = _resolve;
    [self clear];
    resolve(@{ @"filePath": path, @"numberOfPages": @(pages) });
  } @catch (NSException *e) {
    [self failWith:@"render_failed" message:e.reason ?: @"Could not lay the bill out."];
  }
}

- (void)failWith:(NSString *)code message:(NSString *)message
{
  RCTPromiseRejectBlock reject = _reject;
  [self clear];
  if (reject) reject(code, message, nil);
}

- (void)clear
{
  _webView.navigationDelegate = nil;
  _webView = nil;
  _resolve = nil;
  _reject = nil;
}

@end
