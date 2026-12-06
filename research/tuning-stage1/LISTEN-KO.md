# J-WOO 5.4 로컬 청취 평가 도구

기존 J-WOO에서 내보낸 2~20초 길이의 단일 성부 mono PCM16 WAV를 준비합니다. 이 도구는 기존 J-WOO의 설치 파일과 모델을 변경하지 않고, AI를 다시 실행하지 않습니다. 원본은 수정하지 않습니다. 평가용 WAV는 본인 컴퓨터에만 보관하고 모델의 이용 조건을 준수하십시오.

## 환경
Python 3.11 (64-bit), 해당 플랫폼용 jwoo_stretch_lab 실행 파일. 제공 패키지의 실행 파일은 연구용 unsigned 후보이며 OS 보호를 우회하지 않습니다.

Mac Terminal, 압축을 푼 폴더에서:
```sh
python3.11 -m venv .venv
.venv/bin/python -m pip install numpy==1.26.4 Cython==3.0.12 setuptools==75.8.0 wheel==0.45.1
.venv/bin/python -m pip install --no-build-isolation --no-deps pyworld==0.3.5
.venv/bin/python listen_pack.py --wav "/path/to/vocal.wav" --exe ./jwoo_stretch_lab --out ./listen-result
```
Windows PowerShell:
```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install numpy==1.26.4 Cython==3.0.12 setuptools==75.8.0 wheel==0.45.1
.\.venv\Scripts\python.exe -m pip install --no-build-isolation --no-deps pyworld==0.3.5
.\.venv\Scripts\python.exe listen_pack.py --wav "C:\path\to\vocal.wav" --exe .\jwoo_stretch_lab.exe --out .\listen-result
```
Dependency installation requires network; processing and listening do not. Mac may require Xcode command line tools to build PyWORLD if no wheel is available. Do not change security settings to run unsigned code. Use another new output folder for each take.

Open listen-result/listen.html in a local browser. For each of the 3 cases, compare reference and randomly ordered A/B. Rate naturalness, Korean intelligibility, preference and notes. Save evaluation JSON before revealing mapping. Return evaluation JSON plus manifest.json (no WAV required). Repeat with male and female vocals. RMS matching is for listening only and does not represent final mix gain. Testers must listen themselves; generated packs are not evidence of audition. UI operation on a physical machine still requires verification. Do not use this tool with mixed polyphonic audio.

## Decision gate
Review both sexes, pitch and modulation for WORLD, time stretch for Signalsmith. Record actual listener, test conditions and any limitations separately. If Korean intelligibility or naturalness is unacceptable, do not select the engine for that operation. A/B judgments are subjective and not a guarantee of all future vocals. Do not declare stage 1 complete or release production based on tool creation alone.
