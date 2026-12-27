import Cocoa
let app = NSApplication.shared
let win = NSWindow(contentRect:NSRect(x:0,y:0,width:710,height:420),styleMask:[.titled,.closable],backing:.buffered,defer:false)
let ink = NSColor(srgbRed:0.09,green:0.16,blue:0.25,alpha:1)
let teal = NSColor(srgbRed:0.02,green:0.46,blue:0.42,alpha:1)
func label(_ title:String,_ x:Int,_ y:Int,_ width:Int,_ size:CGFloat,_ color:NSColor=ink) -> NSTextField {
 let t=NSTextField(labelWithString:title)
 t.frame=NSRect(x:x,y:y,width:width,height:Int(size*1.45))
 t.font=NSFont.monospacedSystemFont(ofSize:size,weight:.medium)
 t.textColor=color
 win.contentView!.addSubview(t);return t
}
class Lab:NSObject,NSApplicationDelegate {
 var count=0, gate=false, finished=false
 let status=label("Ready",36,223,640,18,teal)
 let meter=label("",36,135,650,42)
 var buttons=[NSButton]()
 func applicationDidFinishLaunching(_ n:Notification) {
  win.title="OpenSkydive Lab"
  win.backgroundColor=NSColor(srgbRed:0.95,green:0.97,blue:0.99,alpha:1)
  win.appearance=NSAppearance(named:.aqua)
  _=label("OPEN SKYDIVE    /    NATIVE CONTROL LAB",36,362,650,14,teal)
  _=label("Calibrate the counter",36,292,650,32)
  _=label("Target 07     Resume if paused, then Finish.",36,263,650,16)
  for (i,title) in ["Add","Subtract","Resume","Finish","Reset"].enumerated(){
   let b=NSButton(title:title,target:self,action:#selector(act(_:)))
   b.frame=NSRect(x:34+129*i,y:70,width:124,height:42)
   b.bezelStyle = .rounded;b.font = .systemFont(ofSize:16,weight:.medium)
   win.contentView!.addSubview(b);buttons.append(b)
  }
  _=label("ESC to stop    /    All changes stay in this window",36,23,650,13)
  refresh();win.center();win.makeKeyAndOrderFront(nil);app.activate(ignoringOtherApps:true)
  NSEvent.addLocalMonitorForEvents(matching:.keyDown){e in if e.keyCode==53 {app.terminate(nil)};return e}
 }
 func refresh(){
  meter.stringValue=String(format:"%02d   ",count)+String(repeating:"▰",count:count)+String(repeating:"▱",count:max(0,7-count))
  status.stringValue=finished ? "Verified • 07" : gate ? "Paused • Resume required" : "Ready • Count \(count)"
  for (i,b) in buttons.enumerated(){ b.isEnabled = i==4 || (!finished && (gate ? i==2 : i != 2)) }
 }
 @objc func act(_ b:NSButton){
  switch b.title {
  case "Add": count=min(10,count+1);if count==3 {gate=true}
  case "Subtract": count=max(0,count-1)
  case "Resume": gate=false
  case "Finish": finished=count==7
  default: count=0;gate=false;finished=false
  }
  refresh()
 }
 func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool{return true}
}
let delegate=Lab()
app.delegate=delegate;app.setActivationPolicy(.regular);app.run()
