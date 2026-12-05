; Taqseem Windows installer (Inno Setup 6). Built by scripts/windows/package.ps1, which passes
; /DAppVersion=... /DDist=<folder with the packaged app> /DOutDir=<where TaqseemSetup.exe goes>.
;
; The wizard asks what setup-windows.bat asked: on a new computer, demo data, your business, or
; your business restored from its cloud backup (paste the connection string); where Taqseem is
; already installed, update and keep the data, start fresh (type DELETE), or restore from the cloud
; backup over the data there (it is backed up first).
; The work after copying the files is done by setup\install.ps1. ASCII only.

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif

[Setup]
AppId={{6B0C3E9A-6F1B-4A3C-9F2B-7A6E1D2C4B58}
AppName=Taqseem
AppVersion={#AppVersion}
AppVerName=Taqseem {#AppVersion}
AppPublisher=Taqseem
DefaultDirName={autopf}\Taqseem
DisableProgramGroupPage=yes
OutputDir={#OutDir}
OutputBaseFilename=TaqseemSetup-{#AppVersion}
Compression=lzma2/max
SolidCompression=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
WizardStyle=modern
UninstallDisplayName=Taqseem
; The Taqseem cube (installer\assets, made by scripts\make-brand-assets.mjs from the logo).
SetupIconFile=assets\taqseem.ico
UninstallDisplayIcon={app}\taqseem.ico
CloseApplications=no
SetupLogging=yes

[Files]
Source: "{#Dist}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "assets\taqseem.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "assets\taqseem-start.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "assets\taqseem-stop.ico"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
; A Start-menu folder: open the website, and stop / start it (setup\control.ps1 asks for
; administrator permission itself). PowerShell runs without a window.
Name: "{autoprograms}\Taqseem\Taqseem"; Filename: "{app}\Taqseem.url"; IconFilename: "{app}\taqseem.ico"
Name: "{autoprograms}\Taqseem\Stop Taqseem"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""{app}\setup\control.ps1"" -Action stop"; IconFilename: "{app}\taqseem-stop.ico"; Comment: "Stop the Taqseem website and database (until started again)"
Name: "{autoprograms}\Taqseem\Start Taqseem"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""{app}\setup\control.ps1"" -Action start"; IconFilename: "{app}\taqseem-start.ico"; Comment: "Start the Taqseem website and database, and open it"
Name: "{autodesktop}\Taqseem"; Filename: "{app}\Taqseem.url"; IconFilename: "{app}\taqseem.ico"; Tasks: desktopicon

[InstallDelete]
; Older versions put a single Taqseem icon straight in the Start menu.
Type: files; Name: "{autoprograms}\Taqseem.lnk"
; The compiled website of the version being replaced: its files have new names in each version,
; so copying over it would leave a mix of both. The data is in ProgramData, never here.
Type: filesandordirs; Name: "{app}\app\.next-package"

[Tasks]
Name: "desktopicon"; Description: "Put a Taqseem icon on the desktop"

[Run]
Filename: "{app}\Taqseem.url"; Description: "Open Taqseem now"; Flags: postinstall shellexec nowait skipifsilent; Check: SetupSucceeded

[UninstallDelete]
Type: files; Name: "{app}\Taqseem.url"

[Code]
var
  UpdatePage: TInputOptionWizardPage;
  ConfirmPage: TInputQueryWizardPage;
  ContentsPage: TInputOptionWizardPage;
  BusinessPage: TInputQueryWizardPage;
  CloudPage: TInputQueryWizardPage;
  Succeeded: Boolean;
  DeleteDataOnUninstall: Boolean;

function DataDir(): String;
begin
  Result := ExpandConstant('{commonappdata}\Taqseem');
end;

function HasData(): Boolean;
begin
  Result := FileExists(DataDir() + '\db\PG_VERSION');
end;

function StartFresh(): Boolean;
begin
  Result := HasData() and (UpdatePage.SelectedValueIndex = 1);
end;

function NeedsContents(): Boolean;
begin
  Result := (not HasData()) or StartFresh();
end;

{ "Restore from the cloud backup" straight from the "already installed" page: the data here is
  replaced (the restore backs it up first), without typing DELETE. }
function RestoreOverData(): Boolean;
begin
  Result := HasData() and (UpdatePage.SelectedValueIndex = 2);
end;

function WantsRestore(): Boolean;
begin
  Result := RestoreOverData() or (NeedsContents() and (ContentsPage.SelectedValueIndex = 2));
end;

function SetupSucceeded(): Boolean;
begin
  Result := Succeeded;
end;

procedure InitializeWizard();
begin
  UpdatePage := CreateInputOptionPage(wpSelectDir,
    'Taqseem is already installed', 'What should happen to the data on this computer?',
    'Your orders, bills, payments, stock and customers are kept in a separate data folder.',
    True, False);
  UpdatePage.Add('Update Taqseem and keep all my data (recommended)');
  UpdatePage.Add('Start fresh: DELETE ALL DATA and begin with an empty database');
  UpdatePage.Add('Restore my business from the cloud backup (replaces the data here; a backup of it is kept)');
  UpdatePage.SelectedValueIndex := 0;

  ConfirmPage := CreateInputQueryPage(UpdatePage.ID,
    'Delete all data?', 'Everything in the database will be deleted for good. There is no undo.',
    'A backup is not made. Type DELETE (in capitals) to confirm, or go Back and choose Update.');
  ConfirmPage.Add('Type DELETE:', False);

  ContentsPage := CreateInputOptionPage(ConfirmPage.ID,
    'What should Taqseem contain?', 'Choose how to start.', '', True, False);
  ContentsPage.Add('Demo data, to try it out (sample companies, products and customers)');
  ContentsPage.Add('My business (empty; you enter your own data)');
  ContentsPage.Add('Restore my business from the cloud backup (new or replacement computer)');
  ContentsPage.SelectedValueIndex := 0;

  BusinessPage := CreateInputQueryPage(ContentsPage.ID,
    'Your business', 'The owner signs in with this email.',
    'A one-time password is shown at the end; the owner chooses a new one at first sign-in.');
  BusinessPage.Add('Business name:', False);
  BusinessPage.Add('Owner''s full name:', False);
  BusinessPage.Add('Owner''s email:', False);

  CloudPage := CreateInputQueryPage(BusinessPage.ID,
    'Restore from the cloud backup', 'Paste the connection string of your cloud backup.',
    'The one you saved when you turned the backup on (or copy it from Neon: Connect, with ' +
    'connection pooling off). It starts with postgresql://. All data, users and passwords come ' +
    'back, and this computer takes over the daily backup.');
  CloudPage.Add('Connection string:', True);
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := False;
  if PageID = UpdatePage.ID then Result := not HasData()
  else if PageID = ConfirmPage.ID then Result := not StartFresh()
  else if PageID = ContentsPage.ID then Result := not NeedsContents()
  else if PageID = BusinessPage.ID then Result := (not NeedsContents()) or (ContentsPage.SelectedValueIndex <> 1)
  else if PageID = CloudPage.ID then Result := not WantsRestore();
end;

function ValidEmail(S: String): Boolean;
var
  At: Integer;
begin
  At := Pos('@', S);
  Result := (At > 1) and (Pos('.', Copy(S, At + 2, Length(S))) > 0) and (Pos(' ', S) = 0);
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if (CurPageID = ConfirmPage.ID) and (ConfirmPage.Values[0] <> 'DELETE') then
  begin
    MsgBox('Type DELETE in capitals to delete all data, or go Back and choose Update.', mbError, MB_OK);
    Result := False;
  end
  else if CurPageID = BusinessPage.ID then
  begin
    if (Length(Trim(BusinessPage.Values[0])) < 2) or (Length(Trim(BusinessPage.Values[1])) < 2) then
    begin
      MsgBox('Enter the business name and the owner''s name.', mbError, MB_OK);
      Result := False;
    end
    else if not ValidEmail(Trim(BusinessPage.Values[2])) then
    begin
      MsgBox('Enter a valid email for the owner.', mbError, MB_OK);
      Result := False;
    end;
  end
  else if (CurPageID = CloudPage.ID) and (Pos('postgres', Lowercase(Trim(CloudPage.Values[0]))) <> 1) then
  begin
    MsgBox('Paste the cloud backup''s connection string. It starts with postgresql://', mbError, MB_OK);
    Result := False;
  end;
end;

{ Quotes a value for the PowerShell command line (double quotes are not allowed inside). }
function Arg(S: String): String;
begin
  StringChangeEx(S, '"', '''', True);
  Result := '"' + Trim(S) + '"';
end;

function PowerShell(): String;
begin
  Result := ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe');
end;

{ Before the program files are replaced, stop the running services (they hold the files open). }
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
  Script: String;
begin
  Result := '';
  Script := ExpandConstant('{app}\setup\remove.ps1');
  if FileExists(Script) then
    Exec(PowerShell(), '-NoProfile -ExecutionPolicy Bypass -File "' + Script + '" -StopOnly',
      '', SW_HIDE, ewWaitUntilTerminated, Code);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Params, Login, Output, Tail, UrlFile: String;
  Lines: TArrayOfString;
  I, Code: Integer;
begin
  if CurStep <> ssPostInstall then Exit;
  if WantsRestore() then
  begin
    { The connection string holds a password: it goes in a file in this setup's own temp folder
      (deleted by the script as soon as it is read, and with the folder at the end), never on the
      command line. }
    UrlFile := ExpandConstant('{tmp}\cloud-url.txt');
    SaveStringToFile(UrlFile, Trim(CloudPage.Values[0]), False);
    Params := '-Mode restore -CloudUrlFile ' + Arg(UrlFile);
  end
  else if not NeedsContents() then
    Params := '-Mode update'
  else if ContentsPage.SelectedValueIndex = 0 then
    Params := '-Mode demo'
  else
    Params := '-Mode business -Business ' + Arg(BusinessPage.Values[0]) +
      ' -Owner ' + Arg(BusinessPage.Values[1]) + ' -Email ' + Arg(BusinessPage.Values[2]);
  if StartFresh() then Params := Params + ' -Fresh';

  WizardForm.StatusLabel.Caption := 'Setting up the database and starting Taqseem (a minute or two)...';
  { Everything the script prints (also errors from PowerShell itself, before the script's own log
    starts) goes to a file, shown when something fails and kept next to the log. }
  Output := DataDir() + '\logs\install-output.txt';
  ForceDirectories(DataDir() + '\logs');
  { An earlier run's file can be left readable but not writable, even by administrators (its
    inherited permissions were removed). The redirect below then fails before the script even
    starts, and the old text is shown as if it were this run's. Deleting it is allowed (the folder
    gives administrators full control), so every run starts with a new file. }
  DeleteFile(Output);
  if FileExists(Output) then
    Exec(ExpandConstant('{sys}\cmd.exe'), '/c takeown /F "' + Output + '" /A >nul 2>&1 & icacls "' +
      Output + '" /reset /Q >nul 2>&1 & del /F /Q "' + Output + '"', '', SW_HIDE,
      ewWaitUntilTerminated, I);
  Exec(ExpandConstant('{cmd}'), '/c ""' + PowerShell() + '" -NoProfile -ExecutionPolicy Bypass -File "' +
    ExpandConstant('{app}\setup\install.ps1') + '" ' + Params + ' > "' + Output + '" 2>&1"',
    '', SW_HIDE, ewWaitUntilTerminated, Code);
  Succeeded := Code = 0;
  { The script deletes it on reading; this covers a script that stopped before that. }
  if UrlFile <> '' then DeleteFile(UrlFile);
  { Readable by everyone on this computer (it holds no passwords), now that nothing has it open. }
  Exec(ExpandConstant('{sys}\icacls.exe'), '"' + Output + '" /grant *S-1-5-32-545:R /Q',
    '', SW_HIDE, ewWaitUntilTerminated, I);
  if not Succeeded then
  begin
    { The FAILED line says what went wrong; otherwise the last lines that have text. }
    Tail := '';
    if LoadStringsFromFile(Output, Lines) then
    begin
      for I := 0 to GetArrayLength(Lines) - 1 do
        if Pos('FAILED:', Lines[I]) = 1 then Tail := Tail + Lines[I] + #13#10;
      if Tail = '' then
        for I := GetArrayLength(Lines) - 15 to GetArrayLength(Lines) - 1 do
          if (I >= 0) and (Trim(Lines[I]) <> '') then Tail := Tail + Lines[I] + #13#10;
    end;
    if Tail = '' then Tail := '(The setup printed nothing.)' + #13#10;
    SuppressibleMsgBox('Taqseem was copied but could not be set up (code ' + IntToStr(Code) + ').' + #13#10 + #13#10 +
      Tail + #13#10 +
      'The details are in ' + DataDir() + '\logs\install-output.txt. Your data is not deleted: ' +
      'send this message to support, or run TaqseemSetup again.', mbError, MB_OK, IDOK);
    Exit;
  end;
  { The first sign-in only after a new installation (or a fresh start): the file stays in the data
    folder, so after an update it would otherwise be shown every time. SuppressibleMsgBox: a silent
    setup (/SUPPRESSMSGBOXES) does not stop and wait for OK. }
  if (NeedsContents() or RestoreOverData()) and LoadStringsFromFile(DataDir() + '\first-login.txt', Lines) then
  begin
    Login := '';
    for I := 0 to GetArrayLength(Lines) - 1 do Login := Login + Lines[I] + #13#10;
    SuppressibleMsgBox(Login + #13#10 + '(Saved in ' + DataDir() + '\first-login.txt)',
      mbInformation, MB_OK, IDOK);
  end;
end;

function InitializeUninstall(): Boolean;
begin
  DeleteDataOnUninstall := MsgBox('Also delete all Taqseem data on this computer?' + #13#10 + #13#10 +
    'Yes: the database, backups and settings are deleted for good.' + #13#10 +
    'No: they stay in ' + DataDir() + ' and are used again if Taqseem is installed later.',
    mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES;
  Result := True;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Code: Integer;
  Params: String;
begin
  if CurUninstallStep <> usUninstall then Exit;
  Params := '';
  if DeleteDataOnUninstall then Params := ' -DeleteData';
  Exec(PowerShell(), '-NoProfile -ExecutionPolicy Bypass -File "' +
    ExpandConstant('{app}\setup\remove.ps1') + '"' + Params, '', SW_HIDE, ewWaitUntilTerminated, Code);
end;
