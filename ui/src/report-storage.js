function openReports(){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('tm-simulation-reports',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('runs',{keyPath:'id'});
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}

async function useStore(mode,operation){
  const db=await openReports();
  try{
    return await new Promise((resolve,reject)=>{
      const transaction=db.transaction('runs',mode);
      const request=operation(transaction.objectStore('runs'));
      transaction.oncomplete=()=>resolve(request.result);
      transaction.onabort=()=>reject(transaction.error);
    });
  }finally{
    db.close();
  }
}

export const restoreReports=async()=>(
  await useStore('readonly',store=>store.getAll())
).sort((a,b)=>b.run_date.localeCompare(a.run_date));

export const saveReport=report=>useStore('readwrite',store=>store.put(report));
