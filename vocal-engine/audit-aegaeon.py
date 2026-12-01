# Read only archive inspection; no installation, model execution or redistribution.
import hashlib, html, json, pathlib, re, tempfile, urllib.parse, urllib.request, zipfile, sys, shutil
PAGE = "https://www.mediafire.com/file/ffixezrw1akhz5o/AEGAEON_%2528UTAU_PLUS%2529.zip/file"
def safe(url):
    p=urllib.parse.urlsplit(url)
    return p.scheme=="https" and p.hostname and (p.hostname=="www.mediafire.com" or p.hostname.endswith(".mediafire.com")) and not p.username and not p.password
class Redirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        if not safe(newurl): raise ValueError("Unexpected download redirect")
        return super().redirect_request(req,fp,code,msg,headers,newurl)
opener=urllib.request.build_opener(Redirect())
def get(url):
    if not safe(url): raise ValueError("Unexpected download host")
    return opener.open(urllib.request.Request(url,headers={"User-Agent":"J-WOO-Model-Review/1.0"}),timeout=60)
with tempfile.TemporaryDirectory(prefix="jwoo-license-audit-") as directory:
    with get(PAGE) as r:
        page=r.read(2*1024*1024).decode("utf-8",errors="replace")
    tags=re.findall(r"<a\b[^>]*>",page,re.I)
    tags=[t for t in tags if re.search(r'\bid=["\']downloadButton["\']',t,re.I)]
    if len(tags)!=1: raise ValueError("Official direct download button unavailable; no bypass attempted")
    match=re.search(r'\bhref=["\']([^"\']+)["\']',tags[0],re.I)
    if not match: raise ValueError("No direct URL")
    url=html.unescape(match.group(1))
    if not safe(url) or not urllib.parse.urlsplit(url).hostname.startswith("download"): raise ValueError("Unrecognized official download")
    archive=pathlib.Path(directory)/"model.zip"
    h=hashlib.sha256(); size=0
    with get(url) as r, archive.open("xb") as f:
        while True:
            block=r.read(1024*1024)
            if not block: break
            size+=len(block)
            if size>700*1024*1024: raise ValueError("Archive exceeds limit")
            h.update(block);f.write(block)
    with zipfile.ZipFile(archive) as z:
        infos=z.infolist()
        if len(infos)>20000 or sum(i.file_size for i in infos)>4*1024**3: raise ValueError("Archive limits")
        print(json.dumps({"status":"ARCHIVE_READ_ONLY","sha256":h.hexdigest(),"bytes":size,"entries":len(infos),"installed":False,"rendered":False},ensure_ascii=True))
        # Inspect model configuration metadata without extracting or executing it.
        for info in infos:
            base=pathlib.PurePosixPath(info.filename).name.lower()
            if info.file_size<=131072 and base in ("dsconfig.yaml","character.yaml","phonemes.txt","dsdict-ko.yaml"):
                raw=z.read(info)
                content=raw.decode("utf-8-sig",errors="replace")
                if base=="phonemes.txt":
                    tokens=content.split()
                    print(json.dumps({"phoneme_file":info.filename,"count":len(tokens),"korean_prefixed":sum(t.startswith("ko/") for t in tokens),"sha256":hashlib.sha256(raw).hexdigest()}))
                elif base=="dsdict-ko.yaml":
                    print(json.dumps({"korean_dictionary":info.filename,"sha256":hashlib.sha256(raw).hexdigest()}))
                else:
                    print(json.dumps({"config":info.filename,"selected":[line.strip()[:160] for line in content.splitlines() if re.match(r"^\s*(languages|language|phonemizer|phonemes|use_lang_id|use_language_id|acoustic|vocoder):",line,re.I)][:12]}))
        found=0
        for i in infos:
            base=pathlib.PurePosixPath(i.filename).name
            if i.file_size>65536 or i.is_dir():continue
            if not re.search(r"readme|terms|license|licence|規約|利用|character\.txt",base,re.I):continue
            if not re.search(r"\.(txt|md|yaml|yml)$",base,re.I):continue
            data=z.read(i)
            for encoding in ("utf-8-sig","cp932","utf-16"):
                try: content=data.decode(encoding);break
                except UnicodeError:continue
            else:continue
            found+=1
            print(json.dumps({"document":i.filename,"sha256":hashlib.sha256(data).hexdigest(),"excerpt":[line.strip()[:180] for line in content.splitlines() if re.search(r"commercial|religio|redistribut|credit|permission|商用|宗教|再配布|利用規約|상업|종교",line,re.I)][:10]},ensure_ascii=True))
            if found>=10:break
        print(json.dumps({"status":"MANUAL_TERMS_REVIEW_REQUIRED","documents":found,"rights_approved":False}))
    if len(sys.argv)>1:
        if len(sys.argv)!=3 or sys.argv[1]!="--retain-pinned-for-ci-compatibility": raise ValueError("Unexpected arguments")
        if h.hexdigest()!="83e209f9b0fc6e91eac8eb114762646304baef14123b062af1688bb9948870cc" or size!=526200550: raise ValueError("Reviewed archive changed")
        target=pathlib.Path(sys.argv[2])
        if not target.is_absolute() or target.suffix!=".zip": raise ValueError("Invalid isolated archive path")
        with archive.open("rb") as source, target.open("xb") as output:
            shutil.copyfileobj(source,output)
        print("PINNED_ARCHIVE_READY_FOR_ISOLATED_COMPATIBILITY_ONLY")
