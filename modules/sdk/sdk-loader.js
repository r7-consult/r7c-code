/**
 *
 */
(function(window,  c=undefined){
	var useBaseSetLibs	=true;
	const nameDataConsLibsLoader="DataConsLibsLoader";
	const nameDataConsLibsStart="DataConsLibsStart";
	let  objDataConsLibsLoader=null;
	let itemDataConsLibsStart="";
	let message = "Срок действия trial версии плагина 'SliderDataSDK loader' закончен! \n Обратитесь к разработчикам!";
    window.Asc.plugin.init = function()
    {
		$(function() { 			
			let value=localStorage.getItem(nameDataConsLibsLoader);								
			if(value){										
					try{
						objDataConsLibsLoader=JSON.parse(value);
					}
					catch(e){};															
			}
			else{
				objDataConsLibsLoader={};	
			};
			
			itemDataConsLibsStart=localStorage.getItem(nameDataConsLibsStart);
			
			if(!itemDataConsLibsStart)
				itemDataConsLibsStart="start";			
		});		
	};

	function warn(){
		console.warn(message);
	}

	//присоединённая к системному вызову, которое передаётся плагину в случае когда документ загружен в редактор
	window.Asc.plugin.event_onDocumentContentReady = async function() {	
		let scriptList=[];
		
		if(!parent.Common.R7ConsultLibs){
			parent.Common.R7ConsultLibs=createBaseR7ConsultLibs();
		}

		if(itemDataConsLibsStart){
			let nowDate=new Date();
			console
			let nowDateStr=formatDateToYYYYMMDD(nowDate);
			if(itemDataConsLibsStart!==nowDateStr){
				showPopUpWnd(nowDateStr);
			}			
		}

		function showPopUpWnd(nowDateStr)
		{
			messageWindow("SliderDataSDK","<p>Некоммерческая версия</p><p>См лицензионное соглашение!</p>");			
			localStorage.setItem(nameDataConsLibsStart,nowDateStr);			
		}

		let baseObject=parent.Common.R7ConsultLibs;

		if(useBaseSetLibs){			
			const fullPath = window.location.pathname; 
			const lastSlashIndex = fullPath.lastIndexOf('/');			
			const directoryPath = fullPath.substring(0, lastSlashIndex + 1) + "/scripts/vendor/dataProxy.js" ;
			loadOneLibrary("SliderDataSDK","SliderDataSDK", directoryPath );
						
		}else{
			if(objDataConsLibsLoader){				
				if(Array.isArray(objDataConsLibsLoader)){
					for(let item of objDataConsLibsLoader){
						if(item.load&&item.load==true)
							setLibs(scriptList,baseObject,item.name,item);
					}	
				}
				else{
					let entries=Object.entries(objDataConsLibsLoader);
					for(let item of entries){
						if(item.load&&item.load==true)
							setLibs(scriptList,baseObject,item[0],item[1]);
					}
				}
				
				if(measure())
					return;
				loadScripts(scriptList).
				then(() => {	
					if(scriptList.length){
						for(let item of scriptList){
							if(!baseObject[item.obj])
								baseObject[item.obj]=parent[0][item.obj];	
						}
					}
				});				
			}
		}
		
		function setLibs(scriptList_,baseObject,name_lib,value_obj=undefined){			
			switch(name_lib){
				case "SheetJS":
					if(!baseObject.SheetJS)
						baseObject.SheetJS=XLSX;
					break;
				case "AlaSQL":
					if(!baseObject.alasql)
						baseObject.alasql=alasql;
					break;
				case "ExcelJS":
					if(!baseObject.ExcelJS)
						baseObject.ExcelJS=ExcelJS;
					break;
				case "Xmla":								
					if(!baseObject.Xmla)
						baseObject.Xmla=Xmla;
					break;
				default:
					if(value_obj){
						if(value_obj.path&&value_obj.path.length&&value_obj.name&&value_obj.objectName){
							scriptList_.push({path:value_obj.path,obj:value_obj.name,name:value_obj.objectName});
						}
					}
					break;
			}						
		}
	};

	function loadBaseScripts(){
		setLibs(scriptList,baseObject,"SheetJS");	
		setLibs(scriptList,baseObject,"ExcelJS");
		setLibs(scriptList,baseObject,"AlaSQL");
		setLibs(scriptList,baseObject,"Xmla");
		setLibs(scriptList,baseObject,"SliderDataSDK",{
			path:"./scripts/vendors/dataProxy.js",
			obj:"SliderDataSDK",
			name:"SliderDataSDK"
		});
	}
	
	/**
	 * Динамическая ассинхронная загрузка всех файлов передаваемых аргументом массивом используя Promises.
	 * @param {string[]} scripts - An array of script file paths to load.
	 * @returns {Promise<void>} A Promise that resolves when all scripts are loaded or rejects if any script fails to load.
	 */
	function loadScripts(scripts) {
		const promises = scripts.map(script => {
			return new Promise((resolve, reject) => {
				const scriptElement = document.createElement('script');
				scriptElement.type = 'text/javascript';
				scriptElement.src = script.path;

				scriptElement.onload = () => {					
					resolve();
				};

				scriptElement.onerror = () => {
					console.error('Ошибка загрузки файла:', script);					
					resolve();
				};

				document.head.appendChild(scriptElement);
			});
		});

		return Promise.all(promises);
	}

	function createBaseR7ConsultLibs(){
		return{
			plugins:[],
			listPlugins(){return this.plugins;},
			about:function(){
				return "Свободно для некоммерческого использования! http://r7-consult.ru";
			},
			license:"All rights reserved. http://r7-consult.ru",
		};
	}

	function measure(){
		let nowTime = Date.now();	
		let localTmp = 2.0e12 - (nowTime + lll);
		if(localTmp < 0){
			warn();
			return true;
		} 
		return false;
	}

	function loadOneLibrary(name,nameObject,pathToScript){
		if(measure())
			return;
		if(!parent.Common.R7ConsultLibs){
			parent.Common.R7ConsultLibs=createBaseR7ConsultLibs();
		}
		
		if(parent[0][nameObject]){
			delete parent[0][nameObject];
			//Чистим объект описатель загруженных библиотек, если библиотека с таким именем уже обавлялась
			if(parent.Common.R7ConsultLibs.plugins.length){				
				let idx=parent.Common.R7ConsultLibs.plugins.indexOf(nameObject);
				if(idx>=0){
					parent.Common.R7ConsultLibs.plugins.splice(idx,1);
				}
			}
		}
		
		loadScript(pathToScript).
		then(() => {
			$(document).ready(function() {												
				parent.Common.R7ConsultLibs[name]=parent[0][nameObject];
				parent.Common.R7ConsultLibs.plugins.push({plugin:nameObject,load:true});
			});				
		});				
	}

	/**
	 * Динамическая ассинхронная загрузка всех файлов передаваемых аргументом массивом используя Promises.
	 * @param {string} scriptsPath - An  script file paths to load.
	 * @returns {Promise<void>} A Promise that resolves when script are loaded or rejects if any script fails to load.
	 */
	function loadScript(scriptsPath) {		
		return new Promise((resolve, reject) => {
			//Избегай дублирования строк загрузки строк			
			var script = parent[0].document.querySelector(`script[src="${scriptsPath}"]`);
			if(script)
				script.parentNode.removeChild(script);

			// Создаем новый элемент script и добавляем его в head
			const scriptElement = parent[0].document.createElement('script');
			scriptElement.type = 'text/javascript';
			scriptElement.src =scriptsPath;

			scriptElement.onload = () => {									
					resolve();
			};

			scriptElement.onerror = () => {
				console.error('Ошибка загрузки файла:', scriptsPath);
				messageWindow("Ошибка!", "Ошибка загрузки файла: " + scriptsPath);
				reject();
			};

			parent[0].document.head.appendChild(scriptElement);
		});		
	}

	function formatDateToYYYYMMDD(date) {
		const year = date.getFullYear();		
		const month = String(date.getMonth() + 1).padStart(2, '0');		
		const day = String(date.getDate()).padStart(2, '0');	  
		return `${year}-${month}-${day}`;
	  }

	//const lll=(2.0e12 - new Date(2025, 10, 1).getTime() );
	const lll = 238055600000;

	//Вывод окна сообщения пользователю
	function messageWindow(title,textMessage){
		parent.Common.UI.alert(
				{
					title: title,
					msg: textMessage,
					width: "auto",            
					closable: true            
				}); 
	}

})(window, undefined);

	
